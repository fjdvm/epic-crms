import { ADVISOR_DAILY_CAP, finishAsk, questionsLeftToday, releaseAsk, reserveAsk } from "@/features/ai-insights/advisor/log";
import { loadSnapshot } from "@/features/ai-insights/advisor/snapshot";
import { advisorTools, databaseData } from "@/features/ai-insights/advisor/tools";
import { z } from "zod";

import { advisorStream, maskedTurnText, systemFor, trimTurns, type AdvisorTurn } from "@/lib/ai/advisor";
import { GUARD_HISTORY_TURNS, guardModels, judgeTopic, memoize, refuses, topicGuardMiddleware } from "@/lib/ai/guardrails/topic";
import { configuredStructuredModels } from "@/lib/ai/structured";
import { crmsDatabase } from "@/lib/crms-db";
import { advisorMinute } from "@/lib/rate-limit/ai-gate";
import { rateLimitedResponse } from "@/lib/rate-limit/burst";
import { database } from "@/lib/db";
import { gatewayAuditTrail } from "@/lib/gateway";
import { DASHBOARD_DATA_MODULES, DASHBOARD_MODULE, PRODUCTS_STOCKS_MODULE } from "@/lib/portal/config";
import { canSeeAiInsights, getShell, heldModules, requireModule } from "@/lib/portal/staff";

const headers = { "Cache-Control": "private, no-store" };
const ADVISOR_MODULES = [...DASHBOARD_DATA_MODULES, PRODUCTS_STOCKS_MODULE];
const MAX_BODY_TURNS = 60;
const UNAVAILABLE = "The AI couldn't answer just now. Try again.";

/** The conversation the drawer sends: at most MAX_BODY_TURNS turns, ending in a question that is not blank. */
const requestSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(20_000) }))
    .min(1)
    .max(MAX_BODY_TURNS)
    // zod still runs this on a list that failed min(1), so the last turn may be missing.
    .refine((messages) => messages.at(-1)?.role === "user" && messages.at(-1)?.text.trim() !== ""),
});

function turns(body: unknown): AdvisorTurn[] | null {
  const parsed = requestSchema.safeParse(body);
  return parsed.success ? parsed.data.messages : null;
}

type Staff = Awaited<ReturnType<typeof requireModule>>;

/** The person asking, or the refusal to send back. */
async function allowed(request?: Request): Promise<Staff | Response> {
  if (request && (request.headers.get("x-creoms-ai-insight") !== "1" || request.headers.get("sec-fetch-site") === "cross-site"))
    return Response.json({ ok: false, reason: "Forbidden request." }, { status: 403, headers });
  const staff = await requireModule(DASHBOARD_MODULE);
  if (!canSeeAiInsights(staff.role)) return Response.json({ ok: false, reason: "Your Role cannot open AI insights." }, { status: 403, headers });
  return staff;
}

/** How many questions this person has left today, for the drawer's counter. */
export async function GET(): Promise<Response> {
  const staff = await allowed();
  if (staff instanceof Response) return staff;
  const left = await questionsLeftToday(crmsDatabase(), staff.id).catch(() => ADVISOR_DAILY_CAP);
  return Response.json({ left }, { headers });
}

/**
 * Ask AI: one question about the shop, answered as a text stream from the shop snapshot and read-only look-ups limited
 * to the person's Modules. Advice only: nothing here changes the shop or reaches a customer. Logged with their name.
 */
export async function POST(request: Request): Promise<Response> {
  const staff = await allowed(request);
  if (staff instanceof Response) return staff;
  const conversation = turns(await request.json().catch(() => null));
  if (!conversation) return Response.json({ ok: false, reason: "Invalid request." }, { status: 400, headers });

  // Too many questions in a minute: refused before one of today's questions is taken.
  const minute = await advisorMinute(staff.id);
  if (!minute.allowed) {
    const wait = minute.notice.retryAfter ?? 60;
    return rateLimitedResponse("ai_minute", wait, { ok: false, reason: `Too many questions at once. Wait ${wait}s.` });
  }

  const crms = crmsDatabase();
  const question = maskedTurnText(conversation.at(-1)!.text.trim());
  // The question takes its place in today's cap before anything is asked, so parallel requests can't pass it.
  const reservation = await reserveAsk(crms, staff, question).catch(() => undefined);
  if (reservation === undefined) return Response.json({ ok: false, reason: UNAVAILABLE }, { status: 503, headers });
  if (reservation === null)
    return Response.json({ ok: false, error: "rate_limited", scope: "ai_daily", reason: `You've used today's ${ADVISOR_DAILY_CAP} questions. They reset at midnight.` }, { status: 429, headers });
  const release = () => releaseAsk(crms, reservation);

  try {
    const sources = { source: database(), crms };
    const [modules, shell] = await Promise.all([heldModules(ADVISOR_MODULES), getShell().catch(() => null)]);
    const snapshot = await loadSnapshot(sources, modules).catch(() => "The shop snapshot could not be read just now.");
    const used: { name: string; input: unknown }[] = [];
    const models = configuredStructuredModels();
    // The Topic guard decides once per question, before any model answers; an off-topic question gets the fixed refusal.
    const recent = conversation.slice(0, -1).slice(-GUARD_HISTORY_TURNS).map((turn) => ({ role: turn.role, text: maskedTurnText(turn.text) }));
    const verdict = memoize(() => judgeTopic({ question, recent, models }));
    const answer = await advisorStream({
      models: guardModels(models, topicGuardMiddleware(verdict)),
      system: `${systemFor(staff.role, shell?.permittedPages ?? [])}\n\n## Shop snapshot\n${snapshot}`,
      messages: trimTurns(conversation),
      tools: advisorTools(databaseData(sources), modules, used),
      beforeAttempt: () => { used.length = 0; },
      onDone: async ({ text, model }) => {
        const decided = await verdict();
        const refused = refuses(decided);
        await finishAsk(crms, gatewayAuditTrail, staff, reservation, { tools: [...used], answer: text, model: refused ? "topic guard" : model, guard: decided.verdict });
      },
      onFailed: release,
    });
    if (!answer) {
      await release().catch(() => {});
      return Response.json({ ok: false, reason: UNAVAILABLE }, { status: 503, headers });
    }
    return new Response(answer.stream, {
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8", "x-advisor-left": String(reservation.left), "x-advisor-model": answer.model },
    });
  } catch {
    await release().catch(() => {});
    return Response.json({ ok: false, reason: UNAVAILABLE }, { status: 503, headers });
  }
}
