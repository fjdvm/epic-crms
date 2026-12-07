import { describe, expect, it } from "vitest";

import { advisorMinute, AI_DAILY_LIMIT, AI_MINUTE_LIMIT, aiGateFor } from "@/lib/rate-limit/ai-gate";
import type { Limiter, Window } from "@/lib/rate-limit/limiter";

/** Counts like the Postgres limiter, recording the windows it was asked about. */
function memoryLimiter(start: Record<string, number> = {}) {
  const counts = new Map<string, number>(Object.entries(start));
  const windows: Record<string, Window> = {};
  const limiter: Limiter = {
    async hit(key, limit, window, now = new Date()) {
      windows[key] = window;
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return count <= limit ? { allowed: true, count, retryAfterSec: 0 } : { allowed: false, count, retryAfterSec: Math.max(1, Math.ceil((window.end.getTime() - now.getTime()) / 1000)) };
    },
    async prune() { return 0; },
  };
  return { limiter, windows };
}

describe("the shared AI limit", () => {
  it("is 10 a minute and 150 a day per person", () => {
    expect([AI_MINUTE_LIMIT, AI_DAILY_LIMIT]).toEqual([10, 150]);
  });

  it("allows 10 calls in a minute, then says wait", async () => {
    const { limiter } = memoryLimiter();
    const gate = aiGateFor("rhea", () => limiter);
    for (let i = 0; i < AI_MINUTE_LIMIT; i++) expect(await gate()).toEqual({ allowed: true });
    expect(await gate()).toMatchObject({ allowed: false, notice: { scope: "ai_minute" } });
  });

  it("after 150 in a day, says the day is used up until Manila midnight", async () => {
    const { limiter, windows } = memoryLimiter({ "ai:day:rhea": AI_DAILY_LIMIT });
    const result = await aiGateFor("rhea", () => limiter)();
    expect(result).toMatchObject({ allowed: false, notice: { scope: "ai_daily" } });
    const day = windows["ai:day:rhea"];
    expect(day.end.getTime() - day.start.getTime()).toBe(24 * 60 * 60 * 1000);
    expect(day.start.getUTCHours()).toBe(16); // midnight in Manila
    expect(result.allowed === false && result.notice.resetsAt).toBe(day.end.toISOString());
  });

  it("keeps people apart", async () => {
    const { limiter } = memoryLimiter({ "ai:min:rhea": AI_MINUTE_LIMIT });
    expect(await aiGateFor("liza", () => limiter)()).toEqual({ allowed: true });
  });

  it("allows the call when the limiter can't start", async () => {
    expect(await aiGateFor("rhea", () => { throw new Error("no database"); })()).toEqual({ allowed: true });
    expect(await advisorMinute("rhea", () => { throw new Error("no database"); })).toEqual({ allowed: true });
  });
});

describe("Copilot's per-minute limit", () => {
  it("is 5 questions a minute", async () => {
    const { limiter } = memoryLimiter();
    for (let i = 0; i < 5; i++) expect(await advisorMinute("rhea", () => limiter)).toEqual({ allowed: true });
    expect(await advisorMinute("rhea", () => limiter)).toMatchObject({ allowed: false, notice: { scope: "ai_minute" } });
  });
});
