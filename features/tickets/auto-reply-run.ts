import type postgres from "postgres";

import { recordAudit, type AuditTrail } from "@/lib/audit-trail";
import { closedReason, closingTime, describeOpening, nextOpening, type WeekHours } from "@/lib/manila-time";
import { TICKETS_MODULE } from "@/lib/portal/config";
import type { AutoReplyResult } from "@/lib/storefront";

import { autoReplyTrigger, MAX_WAIT_HOURS, noReplyDueAt, type AutoReplyTrigger, type WaitingMessage } from "./auto-reply";

export interface AutoReplyDeps {
  crms: postgres.Sql;
  /** The storefront database, read-only: Tickets and their Messages. */
  storefront: postgres.Sql;
  week: () => Promise<WeekHours>;
  holidays: () => Promise<Set<string>>;
  ask: (input: { ticketId: number; customerMessageId: number; trigger: AutoReplyTrigger; teamBackAt?: string }) => Promise<AutoReplyResult>;
  audit: AuditTrail;
  now?: Date;
}

const AI_ACTOR = { type: "process" as const, id: "ai-auto-reply", display_name: "AI assistant" };

/** Open Tickets whose latest Customer-visible Message is the Customer's, and recent. */
export async function waitingMessages(storefront: postgres.Sql, crms: postgres.Sql, now: Date): Promise<WaitingMessage[]> {
  const since = new Date(now.getTime() - MAX_WAIT_HOURS * 3_600_000);
  const rows = await storefront<{ ticket_id: number; message_id: number; created_at: Date }[]>`
    select t.id as ticket_id, m.id as message_id, m.created_at
    from tickets t
    join lateral (
      select id, sender, created_at from ticket_messages where ticket_id = t.id and not internal order by id desc limit 1
    ) m on true
    where t.status = 'open' and m.sender = 'customer' and m.created_at >= ${since}`;
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.ticket_id);
  const [auto, asked] = await Promise.all([
    crms<{ ticket_id: number }[]>`select ticket_id from crms.ticket_auto_reply where enabled and ticket_id = any(${ids}::int[])`,
    crms<{ customer_message_id: number }[]>`select customer_message_id from crms.auto_reply_requests
      where customer_message_id = any(${rows.map((r) => r.message_id)}::int[])`,
  ]);
  const on = new Set(auto.map((r) => r.ticket_id));
  const done = new Set(asked.map((r) => r.customer_message_id));
  return rows
    .filter((r) => !done.has(r.message_id))
    .map((r) => ({ ticketId: r.ticket_id, customerMessageId: r.message_id, sentAt: new Date(r.created_at), autoOn: on.has(r.ticket_id) }));
}

export interface SweepResult {
  asked: number;
  replied: number;
  /**
   * When a Message left to Staff during working hours is next due: 15 minutes after it was sent, or when the working
   * hours end if that comes first. Absent when nothing is waiting.
   */
  nextDueAt?: Date;
}

/**
 * One sweep: every waiting Customer Message the AI should answer now is asked of the storefront once. Run after a
 * Customer Message arrives (the storefront's signal), when Staff switch Auto on, by the backstop schedule, and once
 * when the earliest waiting Message is due (`nextDueAt`).
 */
export async function runAutoReplies(deps: AutoReplyDeps): Promise<SweepResult> {
  const now = deps.now ?? new Date();
  const waiting = await waitingMessages(deps.storefront, deps.crms, now);
  if (waiting.length === 0) return { asked: 0, replied: 0 };
  const [week, holidays] = await Promise.all([deps.week(), deps.holidays()]);
  const closed = closedReason(week, holidays, now);
  const closes = closingTime(week, holidays, now);
  const opens = nextOpening(week, holidays, now);
  const teamBackAt = closed && opens ? describeOpening(opens, now) : undefined;

  let asked = 0, replied = 0;
  let nextDueAt: Date | undefined;
  for (const message of waiting) {
    const trigger = autoReplyTrigger(message, { closed, now });
    if (!trigger) {
      // Left to Staff while they work: due after 15 minutes, or at closing if that is sooner.
      const due = closes && closes < noReplyDueAt(message) ? closes : noReplyDueAt(message);
      if (!nextDueAt || due < nextDueAt) nextDueAt = due;
      continue;
    }
    // Claim the Message first, so concurrent sweeps ask once.
    const claimed = await deps.crms`insert into crms.auto_reply_requests (customer_message_id, ticket_id, trigger)
      values (${message.customerMessageId}, ${message.ticketId}, ${trigger}) on conflict do nothing returning customer_message_id`;
    if (claimed.length === 0) continue;
    asked++;
    let result: AutoReplyResult;
    try {
      result = await deps.ask({ ticketId: message.ticketId, customerMessageId: message.customerMessageId, trigger, teamBackAt });
    } catch (error) {
      // Not answered: release the claim so the next sweep tries again.
      console.error(`The AI could not answer Ticket ${message.ticketId}`, error);
      await deps.crms`delete from crms.auto_reply_requests where customer_message_id = ${message.customerMessageId}`;
      continue;
    }
    await deps.crms`update crms.auto_reply_requests set result = ${result.replied ? result.outcome : `skipped:${result.skipped}`}
      where customer_message_id = ${message.customerMessageId}`;
    if (!result.replied) continue;
    replied++;
    await recordAudit(deps.audit, {
      module: TICKETS_MODULE, action: "ticket.ai_auto_replied", outcome: "success", actor: AI_ACTOR,
      target: { type: "ticket", id: String(message.ticketId), display_name: `TKT-${message.ticketId}` },
      description: result.outcome === "answered"
        ? `The AI assistant answered TKT-${message.ticketId} (${trigger}).`
        : `The AI assistant passed TKT-${message.ticketId} to the team (${trigger}${result.reason ? `, ${result.reason}` : ""}).`,
      occurred_at: now.toISOString(),
      metadata: { trigger, outcome: result.outcome, reason: result.reason ?? null, messageId: result.messageId },
      operationId: `ticket-auto-reply:${message.customerMessageId}`,
    });
  }
  return nextDueAt ? { asked, replied, nextDueAt } : { asked, replied };
}
