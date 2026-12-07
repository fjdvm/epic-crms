import { getLimiter, manilaDayWindow, minuteWindow, type Limiter } from "./limiter";
import type { RateLimitNotice } from "./notice";

/** AI calls one person may cause per minute, across Ticket summaries, Drafted replies, suggestions, alert explanations and complaint themes. */
export const AI_MINUTE_LIMIT = 10;
/** The same calls per Philippine day. Fixed in code: there are no Admin AI settings. */
export const AI_DAILY_LIMIT = 150;
/** Copilot questions one person may ask per minute (the 40 a day stay in `advisor/log.ts`). */
export const ADVISOR_MINUTE_LIMIT = 5;

export type AiGateResult = { allowed: true } | { allowed: false; notice: RateLimitNotice };
/** Asked just before a real model call: counts it, or says why it may not happen. */
export type AiGate = () => Promise<AiGateResult>;

/** The shared per-person AI bucket. A limiter that can't run allows the call. */
export function aiGateFor(staffId: string, limiter: () => Limiter = getLimiter): AiGate {
  return async () => {
    let counter: Limiter;
    try {
      counter = limiter();
    } catch {
      return { allowed: true };
    }
    const now = new Date();
    const minute = await counter.hit(`ai:min:${staffId}`, AI_MINUTE_LIMIT, minuteWindow(now), now);
    if (!minute.allowed) return { allowed: false, notice: { scope: "ai_minute", retryAfter: minute.retryAfterSec } };
    const day = manilaDayWindow(now);
    const daily = await counter.hit(`ai:day:${staffId}`, AI_DAILY_LIMIT, day, now);
    if (!daily.allowed) return { allowed: false, notice: { scope: "ai_daily", retryAfter: daily.retryAfterSec, resetsAt: day.end.toISOString() } };
    return { allowed: true };
  };
}

/** Copilot's per-minute limit. A limiter that can't run allows the question. */
export async function advisorMinute(staffId: string, limiter: () => Limiter = getLimiter): Promise<AiGateResult> {
  let counter: Limiter;
  try {
    counter = limiter();
  } catch {
    return { allowed: true };
  }
  const now = new Date();
  const hit = await counter.hit(`ai:advisor-min:${staffId}`, ADVISOR_MINUTE_LIMIT, minuteWindow(now), now);
  return hit.allowed ? { allowed: true } : { allowed: false, notice: { scope: "ai_minute", retryAfter: hit.retryAfterSec } };
}
