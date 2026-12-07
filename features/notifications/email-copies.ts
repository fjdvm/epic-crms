import type postgres from "postgres";

import type { AuditEvent } from "@/lib/audit-trail";
import { savePendingAudit } from "@/lib/pending-audit";
import { isAssignable, shopRole } from "@/lib/portal/roles";
import { escalationReasonLabel } from "@/features/tickets/escalate-reasons";
import type { SendAppEmail } from "@/features/tickets/ticket-actions";

import { describeNotification } from "./describe";
import { EMAIL_CATEGORY_OF, EMAILED_KINDS, emailCategoryLabel, MANAGER_EMAIL_CATEGORIES, type EmailCategory } from "./email-categories";
import { DEFAULT_SCHEMA, schemaIdent, visibleTo, type EscalationDetail, type Notification, type NotificationKind, type ReassignDetail, type SentBackDetail, type UnusualActivityDetail, type Viewer } from "./notifications";
import { staffViewer, type PortalCopies } from "./portal-copies";

type Recipient = Awaited<ReturnType<PortalCopies["recipients"]>>[number];

export interface EmailCopies {
  /** Everyone the Portal still lists for CREOMS, with their email; someone deactivated is not listed. */
  recipients(): Promise<Recipient[]>;
  send: SendAppEmail;
}

/** A send the gateway keeps refusing is recorded as failed after this many tries. */
export const EMAIL_MAX_ATTEMPTS = 5;
/** An alert older than this when first seen is marked handled without an email, so a late deploy never sends old news. */
export const EMAIL_FRESH_FOR = 60;
const ACTOR: AuditEvent["actor"] = { type: "process", id: "creoms-staff-email", display_name: "CREOMS Staff email" };

/** One message id per alert and person: the gateway sends one email per id, so a retry never emails twice. */
export const emailMessageId = (notificationId: string, userId: string) => `creoms.email.${notificationId}.${userId}`;

/** Ticket emails (#917) go only to Roles that can be assigned Tickets: never the CEO, VP or Admin. */
const ASSIGNABLE_ONLY: readonly NotificationKind[] = ["ticket-new", "ticket-message", "ticket-not-fixed", "ticket-reassigned"];

/**
 * Email copies of the in-app alerts (#924), beside the Portal copies: the audience is snapshotted once per alert with the
 * bell's own `visibleTo`, and each person is checked again just before sending (still listed by the Portal, still
 * holding the Module, not muted). Each outcome is recorded once, as a pending audit record, with no email address.
 */
export async function syncEmailCopies(writer: postgres.Sql, email: EmailCopies, appUrl: string, schema = DEFAULT_SCHEMA): Promise<void> {
  const s = schemaIdent(writer, schema);
  const unresolved = await writer<{ id: string; fresh: boolean }[]>`
    select n.id::text, n.created_at > now() - ${EMAIL_FRESH_FOR} * interval '1 minute' as fresh
    from ${s}.notifications n where not exists (select 1 from ${s}.email_copy_audiences a where a.notification_id = n.id)`;
  const [pending] = await writer<{ exists: boolean }[]>`select exists(select 1 from ${s}.email_copies where status = 'pending') as exists`;
  if (!unresolved.length && !pending.exists) return;

  let staff: Recipient[];
  try {
    staff = await email.recipients();
  } catch (error) {
    // Without the Portal nobody can be rechecked, so nothing is sent; the work stays for the next sync.
    console.error("Email recipients could not be read", error);
    return;
  }

  if (unresolved.length) {
    await writer.begin(async (tx) => {
      for (const { id, fresh } of unresolved) {
        const claimed = await tx`insert into ${s}.email_copy_audiences (notification_id) values (${id}::bigint)
          on conflict do nothing returning notification_id`;
        if (!claimed.length || !fresh) continue;
        for (const person of staff) {
          await tx`insert into ${s}.email_copies (notification_id, user_id, message_id)
            select id, ${person.id}, ${emailMessageId(id, person.id)} from ${s}.notifications
            where id = ${id}::bigint and kind = any(${EMAILED_KINDS}::text[]) and ${visibleTo(tx, emailViewer(person))}
            on conflict do nothing`;
        }
      }
    });
  }

  // Claiming sets the attempt time, so a concurrent sync skips a copy that is being sent.
  const copies = await writer<(Notification & { userId: string; messageId: string; attempts: number })[]>`
    update ${s}.email_copies c set last_attempt_at = now()
    from ${s}.notifications n
    where n.id = c.notification_id and c.status = 'pending'
      and (c.notification_id, c.user_id) in (select notification_id, user_id from ${s}.email_copies where status = 'pending'
        and (last_attempt_at is null or last_attempt_at < now() - interval '1 minute')
        order by last_attempt_at nulls first, notification_id, user_id limit 100 for update skip locked)
    returning n.id::text, n.kind, n.customer_id as "customerId", n.customer_name as "customerName",
      n.ticket_id as "ticketId", n.order_id as "orderId", n.rating, n.return_id as "returnId", n.detail,
      n.created_at as "createdAt", n.read_at is not null as read, c.user_id as "userId", c.message_id as "messageId", c.attempts`;

  await inBatches(copies, async (copy) => {
    try {
      const category = EMAIL_CATEGORY_OF[copy.kind];
      const person = staff.find((p) => p.id === copy.userId);
      const skip = async (reason: string) => {
        await writer`update ${s}.email_copies set status = 'skipped', reason = ${reason}
          where notification_id = ${copy.id}::bigint and user_id = ${copy.userId} and status = 'pending'`;
      };
      if (!category) return skip("not-emailed");
      // Only the new Claimer is emailed about a move; the previous one keeps the in-app alert.
      if (copy.kind === "ticket-reassigned" && (copy.detail as ReassignDetail | null)?.side !== "new") return skip("not-emailed");
      if (!person) return skip("deactivated");
      if (ASSIGNABLE_ONLY.includes(copy.kind) && !isAssignable(person.role ?? "")) return skip("not-assignable");
      const allowed = await writer`select 1 from ${s}.notifications where id = ${copy.id}::bigint and ${visibleTo(writer, emailViewer(person))}`;
      if (!allowed.length) return skip("no-module");
      if (MANAGER_EMAIL_CATEGORIES.includes(category) && shopRole(person.role ?? "") !== "manager") return skip("not-manager");
      const [muted] = await writer`select 1 from ${s}.email_preferences where user_id = ${person.id} and category = ${category} and muted`;
      if (muted) return skip("muted");
      if (copy.kind === "ticket-message") {
        const burst = await messageBurst(writer, s, copy.id, copy.ticketId, person.id);
        // An earlier Message's email to this person is still being sent: decide once it is.
        if (burst === "wait") return;
        if (burst === "emailed") return skip("burst");
      }
      if (!person.email) return skip("no-email");

      const content = emailContent(copy, category);
      try {
        await email.send({ to: person.email, title: content.title, body: content.body,
          button: { label: "Open in CREOMS", link: new URL(content.href, appUrl).href }, idempotencyKey: copy.messageId });
      } catch (error) {
        const reason = (error instanceof Error ? error.message : String(error)).slice(0, 200);
        // Only a real try counts; a copy left unsent at the batch deadline keeps its count.
        await writer`update ${s}.email_copies set attempts = attempts + 1, reason = ${reason}
          where notification_id = ${copy.id}::bigint and user_id = ${copy.userId}`;
        if (copy.attempts + 1 >= EMAIL_MAX_ATTEMPTS) await record("failed", reason);
        return;
      }
      await record("sent", null);

      async function record(status: "sent" | "failed", reason: string | null) {
        await writer.begin(async (tx) => {
          const [updated] = await tx`update ${s}.email_copies set status = ${status}, reason = ${reason},
              attempts = greatest(attempts, ${copy.attempts + 1})
            where notification_id = ${copy.id}::bigint and user_id = ${copy.userId} and status = 'pending' returning 1`;
          if (!updated) return;
          await savePendingAudit(tx, {
            action: status === "sent" ? "staff_email.sent" : "staff_email.failed",
            outcome: status === "sent" ? "success" : "failure",
            actor: ACTOR,
            target: { type: "staff_user", id: person!.id, display_name: person!.name ?? person!.username ?? person!.id },
            description: status === "sent"
              ? `Emailed ${person!.name ?? "a Staff member"} about ${content.title}`
              : `Could not email ${person!.name ?? "a Staff member"} about ${content.title}: ${reason}`,
            occurred_at: new Date().toISOString(),
            // Never the email address.
            metadata: { notificationId: copy.id, kind: copy.kind, category, messageId: copy.messageId, attempts: copy.attempts + 1, ...(reason ? { reason } : {}) },
            operationId: copy.messageId,
          });
        });
      }
    } catch (error) { console.error("Staff email copy could not be sent", error); }
  });
}

/**
 * A new Customer Message emails each person once per unread burst (#917): not again while they already have an emailed
 * Message alert for this Ticket raised after they last opened or replied to it. An earlier one still pending is waited
 * for, so two Messages in one sync never both email.
 */
async function messageBurst(writer: postgres.Sql, s: ReturnType<typeof schemaIdent>, notificationId: string, ticketId: number | null,
  userId: string): Promise<"first" | "emailed" | "wait"> {
  if (ticketId === null) return "first";
  const [row] = await writer<{ emailed: boolean; waiting: boolean }[]>`
    select coalesce(bool_or(c.status = 'sent'), false) as emailed,
      coalesce(bool_or(c.status = 'pending' and n.id < ${notificationId}::bigint), false) as waiting
    from ${s}.email_copies c join ${s}.notifications n on n.id = c.notification_id
    where c.user_id = ${userId} and n.kind = 'ticket-message' and n.ticket_id = ${ticketId} and n.id <> ${notificationId}::bigint
      and n.created_at > coalesce((select seen_at from ${s}.ticket_seen where ticket_id = ${ticketId} and user_id = ${userId}), '-infinity')`;
  return row.emailed ? "emailed" : row.waiting ? "wait" : "first";
}

/** The bell's viewer for a Portal recipient, with the Manager flag the Manager-only alerts need. */
export function emailViewer(person: Recipient): Viewer {
  return { ...staffViewer(person), manager: shopRole(person.role ?? "") === "manager" };
}

/**
 * What the email says: the Order, Ticket or RMA number, the Customer's display name and a short reason, and where it
 * leads. Free-text notes are left out; the alerts carry no address, phone, Message text or amount.
 */
export function emailContent(n: Notification, category: EmailCategory): { title: string; body: string; href: string } {
  const { text, href } = describeNotification(n);
  const ref = n.ticketId !== null ? `TKT-${n.ticketId}` : n.returnId !== null ? `RMA-${n.returnId}` : n.orderId !== null ? `Order #${n.orderId}` : n.customerName;
  let body = text;
  if (n.kind === "ticket-escalated" && n.detail) {
    const d = n.detail as EscalationDetail;
    body = `${d.by} escalated ${ref} for ${n.customerName}: ${escalationReasonLabel(d.reason)}.`;
  } else if (n.kind === "ticket-sent-back" && n.detail) {
    body = `${(n.detail as SentBackDetail).by} sent ${ref} for ${n.customerName} back to you.`;
  } else if (n.kind === "unusual-activity" && n.detail) {
    // The fixed rule's numbers and what it names; the AI "why" is made only when a person opens the Dashboard.
    const items = (n.detail as UnusualActivityDetail).items ?? [];
    body = `${(n.detail as UnusualActivityDetail).summary}.${items.length ? ` ${items.join(", ")}.` : ""}`;
  }
  return { title: `${emailCategoryLabel(category)}: ${ref}`, body, href };
}

/** Bound outage delays; unattempted work remains durable for the next sync. */
async function inBatches<T>(rows: T[], run: (row: T) => Promise<void>): Promise<void> {
  const deadline = Date.now() + 4_000;
  for (let i = 0; i < rows.length && Date.now() < deadline; i += 10) {
    await Promise.all(rows.slice(i, i + 10).map(run));
  }
}
