import type postgres from "postgres";

import type { AuditEvent } from "@/lib/audit-trail";
import { savePendingAudit } from "@/lib/pending-audit";
import type { SendAppEmail } from "@/features/tickets/ticket-actions";

import { ACTION_LABELS, targetOf } from "./view";
import type { ApprovalRequest } from "./workflow";

/** What an approval notice is about: a new request, a request still waiting, or a decision for the requester. */
export type ApprovalEmailKind = "requested" | "reminder" | "decided";

type Person = { id: string; email?: string; name?: string; username?: string };

const ACTOR: AuditEvent["actor"] = { type: "process", id: "creoms-staff-email", display_name: "CREOMS Staff email" };

/** One message id per notice and person, so a retried delivery never emails twice (#918). */
export const approvalEmailId = (noticeKey: string, userId: string) => `${noticeKey}:${userId}:email`;

/** The notice key a still-waiting reminder is queued under: one per request, never repeated. */
export const reminderNoticeKey = (requestId: string) => `approval:${requestId}:reminder:manager`;

export function approvalEmailKind(key: string, audience: "manager" | "ceo" | "requester"): ApprovalEmailKind {
  if (audience === "requester") return "decided";
  return key.endsWith(":reminder:manager") ? "reminder" : "requested";
}

/**
 * What the email says: the request, the Order or RMA number, who asked and why, and where to act. No amount, address or
 * phone. A decline carries the Manager's reason.
 */
export function approvalEmailContent(request: ApprovalRequest, kind: ApprovalEmailKind, appUrl: string, declineReason?: string | null) {
  const what = ACTION_LABELS[request.action] ?? "Approval";
  const target = targetOf({ action: request.action, targetId: request.target_id, module: request.module });
  const asked = request.requester_id.startsWith("customer:") ? "The Customer" : request.requester_name;
  if (kind === "decided") {
    const approved = ["approved", "executing", "completed"].includes(request.status);
    const reason = !approved && declineReason?.trim() ? ` Reason: ${declineReason.trim()}` : "";
    return {
      title: `Approvals: ${what} for ${target.label} ${approved ? "approved" : "declined"}`,
      body: `${request.manager_name ?? "A Manager"} ${approved ? "approved" : "declined"} your request (${what}, ${target.label}).${reason}`,
      button: { label: "Open in CREOMS", link: new URL(target.href, appUrl).href },
    };
  }
  const reminder = kind === "reminder";
  return {
    title: `Approvals: ${reminder ? "still waiting, " : ""}${what} for ${target.label}`,
    body: reminder
      ? `${asked} asked for approval (${what}, ${target.label}) and nobody has decided it yet: ${request.reason}`
      : `${asked} asked for approval (${what}, ${target.label}): ${request.reason}`,
    button: { label: "Open in CREOMS", link: new URL("/approvals", appUrl).href },
  };
}

/**
 * Emails one approval notice to the people already chosen for its Portal copy (every Manager-level person holding the
 * Module, or the requester). A person who muted Approvals or has no email is skipped. Each sent email is saved once as
 * a staff_email audit record, without the address. A send that fails throws, so the notice is retried with the same ids.
 */
export async function emailApprovalNotice(
  sql: postgres.Sql,
  send: SendAppEmail,
  input: { request: ApprovalRequest; kind: ApprovalEmailKind; key: string; people: Person[]; appUrl: string },
): Promise<void> {
  const { request, kind, key, people, appUrl } = input;
  const declineReason = kind === "decided" && request.status === "declined"
    ? (await sql<{ decline_reason: string | null }[]>`select decline_reason from crms.approval_requests where id = ${request.id}`)[0]?.decline_reason
    : null;
  const content = approvalEmailContent(request, kind, appUrl, declineReason);
  for (const person of people) {
    if (!person.email || await muted(sql, person.id)) continue;
    const messageId = approvalEmailId(key, person.id);
    await send({ to: person.email, title: content.title, body: content.body, button: content.button, idempotencyKey: messageId });
    await savePendingAudit(sql, {
      action: "staff_email.sent", outcome: "success", actor: ACTOR,
      target: { type: "staff_user", id: person.id, display_name: person.name ?? person.username ?? person.id },
      description: `Emailed ${person.name ?? "a Staff member"} about ${content.title}`,
      occurred_at: new Date().toISOString(),
      // Never the email address.
      metadata: { approvalId: request.id, action: request.action, kind, category: "approvals", messageId },
      operationId: messageId,
    });
  }
}

/** A person's Approvals mute; no row means on. If it cannot be read the email still goes, as the default is on. */
async function muted(sql: postgres.Sql, userId: string): Promise<boolean> {
  try {
    const [row] = await sql`select 1 from crms.email_preferences where user_id = ${userId} and category = 'approvals' and muted`;
    return Boolean(row);
  } catch (error) {
    console.error("Email preferences could not be read; sending", error);
    return false;
  }
}
