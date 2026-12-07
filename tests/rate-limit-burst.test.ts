import { describe, expect, test } from "vitest";

import { checkBurst, clientIp, IP_BURST_LIMIT, isRateLimitTarget, SESSION_BURST_LIMIT } from "@/lib/rate-limit/burst";
import type { Limiter, Window } from "@/lib/rate-limit/limiter";

/** An in-memory limiter with the same counting rule as the Postgres one. */
function memoryLimiter(): Limiter {
  const counts = new Map<string, number>();
  return {
    async hit(key: string, limit: number, window: Window, now = new Date()) {
      const id = `${key}@${window.start.toISOString()}`;
      const count = (counts.get(id) ?? 0) + 1;
      counts.set(id, count);
      return count <= limit
        ? { allowed: true, count, retryAfterSec: 0 }
        : { allowed: false, count, retryAfterSec: Math.ceil((window.end.getTime() - now.getTime()) / 1000) };
    },
    async prune() { return 0; },
  };
}

const headers = (init: Record<string, string> = {}) => new Headers({ "x-forwarded-for": "203.0.113.9", ...init });

describe("which requests are limited", () => {
  test.each(["/api/tickets/summary", "/api/dashboard/ai-insights/advisor", "/api/orders/1/packing-slip", "/api/psgc"])("limits %s", (path) => {
    expect(isRateLimitTarget(path, headers())).toBe(true);
  });

  test.each(["/api/cron/ai-insights", "/api/internal/ims-stock", "/api/portal/callback", "/api/health", "/api/ready", "/api/payment-methods", "/api/notifications/sync"])(
    "never limits %s, which other systems call",
    (path) => {
      expect(isRateLimitTarget(path, headers())).toBe(false);
    },
  );

  test("limits a Server Action posted to a page, but not the page itself", () => {
    expect(isRateLimitTarget("/tickets", headers({ "next-action": "abc" }))).toBe(true);
    expect(isRateLimitTarget("/tickets", headers())).toBe(false);
  });
});

describe("the client IP", () => {
  test("is the last forwarded hop, which the client cannot forge", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.9" }))).toBe("203.0.113.9");
  });
});

describe("the burst limit", () => {
  const now = new Date("2026-12-07T10:00:15Z");

  test("lets a session make 60 requests a minute, then answers 429 with Retry-After", async () => {
    const limiter = memoryLimiter();
    for (let i = 0; i < SESSION_BURST_LIMIT; i++) expect(await checkBurst({ headers: headers(), session: "s1" }, limiter, now)).toBeNull();
    const blocked = await checkBurst({ headers: headers(), session: "s1" }, limiter, now);
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get("Retry-After")).toBe("45");
    expect(await blocked?.json()).toEqual({ error: "rate_limited", scope: "burst", retryAfter: 45 });
  });

  test("gives two staff on one store connection their own session limit", async () => {
    const limiter = memoryLimiter();
    for (let i = 0; i < SESSION_BURST_LIMIT; i++) await checkBurst({ headers: headers(), session: "s1" }, limiter, now);
    expect(await checkBurst({ headers: headers(), session: "s2" }, limiter, now)).toBeNull();
  });

  test("still stops one IP that rotates sessions", async () => {
    const limiter = memoryLimiter();
    for (let i = 0; i < IP_BURST_LIMIT; i++) await checkBurst({ headers: headers(), session: `s${i}` }, limiter, now);
    expect((await checkBurst({ headers: headers(), session: "fresh" }, limiter, now))?.status).toBe(429);
  });
});
