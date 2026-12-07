import { randomUUID } from "node:crypto";

import type postgres from "postgres";

import { recordAudit, staffAuditActor, type AuditTrail } from "@/lib/audit-trail";
import { DASHBOARD_MODULE } from "@/lib/portal/config";

/** Questions a person may ask the Advisor per Philippine day. Fixed in code: there are no Admin AI settings. */
export const ADVISOR_DAILY_CAP = 40;

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/** Midnight in Manila at the start of the day `now` falls in. */
function manilaMidnight(now: Date): Date {
  const local = new Date(now.getTime() + MANILA_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - MANILA_OFFSET_MS);
}

export interface AskEntry {
  tools: { name: string; input: unknown }[]; answer: string; model: string;
  /** The Topic guard's verdict on the question: `off_topic` and `injection` were refused without asking a model. */
  guard?: string;
}
/** A question's place in the day's cap, held while it is answered. */
export interface Reservation { id: number; question: string; operationId: string; /** Questions left today after this one. */ left: number }

async function usedToday(sql: postgres.Sql | postgres.TransactionSql, staffId: string, now: Date): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count from crms.ai_advisor_messages where staff_id = ${staffId} and created_at >= ${manilaMidnight(now)}`;
  return row.count;
}

/** How many questions this person has left today, counting ones being answered; never below zero. */
export async function questionsLeftToday(crms: postgres.Sql, staffId: string, now = new Date()): Promise<number> {
  return Math.max(0, ADVISOR_DAILY_CAP - (await usedToday(crms, staffId, now)));
}

/**
 * Takes one of today's questions before the answer starts, or null when none are left. A per-person lock makes the
 * count and the insert one step, so parallel requests can never pass the cap.
 */
export async function reserveAsk(
  crms: postgres.Sql, staff: { id: string; name: string }, question: string, now = new Date(),
): Promise<Reservation | null> {
  const operationId = `ai-advisor:${staff.id}:${randomUUID()}`;
  return crms.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(482, hashtext(${staff.id}))`;
    const used = await usedToday(tx, staff.id, now);
    if (used >= ADVISOR_DAILY_CAP) return null;
    const [row] = await tx<{ id: number }[]>`
      insert into crms.ai_advisor_messages (staff_id, staff_name, question, status, operation_id, created_at)
      values (${staff.id}, ${staff.name}, ${question}, 'pending', ${operationId}, ${now}) returning id`;
    return { id: Number(row.id), question, operationId, left: ADVISOR_DAILY_CAP - used - 1 };
  }) as Promise<Reservation | null>;
}

/** Keeps the answer with the person's name and records it in the audit trail. */
export async function finishAsk(
  crms: postgres.Sql, audit: AuditTrail, staff: { id: string; name: string }, reservation: Reservation, entry: AskEntry, now = new Date(),
): Promise<void> {
  await crms`update crms.ai_advisor_messages
    set tools = ${crms.json(entry.tools as postgres.JSONValue)}, answer = ${entry.answer}, model = ${entry.model}, status = 'answered'
    where id = ${reservation.id}`;
  await recordAudit(audit, {
    module: DASHBOARD_MODULE, action: "ai_advisor.asked", outcome: "success",
    actor: staffAuditActor(staff), target: { type: "ai_advisor", id: reservation.operationId, display_name: reservation.question.slice(0, 120) },
    description: `${staff.name} asked the AI Advisor: ${reservation.question.slice(0, 200)}`,
    occurred_at: now.toISOString(), operationId: reservation.operationId, metadata: { tools: entry.tools.map((t) => t.name), model: entry.model, ...(entry.guard ? { guard: entry.guard } : {}) },
  });
}

/** Gives a question back when no answer came: the AI was unavailable or failed partway. An answered one is kept. */
export async function releaseAsk(crms: postgres.Sql, reservation: Reservation): Promise<void> {
  await crms`delete from crms.ai_advisor_messages where id = ${reservation.id} and status = 'pending'`;
}
