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

export interface AskEntry { question: string; tools: { name: string; input: unknown }[]; answer: string; model: string }

/** How many questions this person has left today; never below zero. */
export async function questionsLeftToday(crms: postgres.Sql, staffId: string, now = new Date()): Promise<number> {
  const [row] = await crms<{ count: number }[]>`
    select count(*)::int as count from crms.ai_advisor_messages where staff_id = ${staffId} and created_at >= ${manilaMidnight(now)}`;
  return Math.max(0, ADVISOR_DAILY_CAP - row.count);
}

/** Keeps one answered question with the person's name, and records it in the audit trail. */
export async function recordAsk(
  crms: postgres.Sql, audit: AuditTrail, staff: { id: string; name: string }, entry: AskEntry, now = new Date(),
): Promise<void> {
  const operationId = `ai-advisor:${staff.id}:${now.getTime()}`;
  await crms`insert into crms.ai_advisor_messages (staff_id, staff_name, question, tools, answer, model, operation_id, created_at)
    values (${staff.id}, ${staff.name}, ${entry.question}, ${crms.json(entry.tools as postgres.JSONValue)}, ${entry.answer}, ${entry.model},
      ${operationId}, ${now}) on conflict (operation_id) do nothing`;
  await recordAudit(audit, {
    module: DASHBOARD_MODULE, action: "ai_advisor.asked", outcome: "success",
    actor: staffAuditActor(staff), target: { type: "ai_advisor", id: operationId, display_name: entry.question.slice(0, 120) },
    description: `${staff.name} asked the AI Advisor: ${entry.question.slice(0, 200)}`,
    occurred_at: now.toISOString(), operationId, metadata: { tools: entry.tools.map((t) => t.name), model: entry.model },
  });
}
