import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createLimiter, manilaDayWindow, minuteWindow, type Limiter } from "@/lib/rate-limit/limiter";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;
let limiter: Limiter;

beforeAll(async () => {
  db = await startTestDatabase();
  await db.sql`create schema if not exists crms`;
  await db.sql.unsafe(readFileSync("docs/db/crms-api-rate-limits.sql", "utf8"));
  // Safe to rerun, as the file says.
  await db.sql.unsafe(readFileSync("docs/db/crms-api-rate-limits.sql", "utf8"));
  limiter = createLimiter(db.sql);
}, 60_000);
afterAll(async () => { await db.close(); });

describe("the rate limiter", () => {
  it("allows up to the limit in one window, then blocks until the window ends", async () => {
    const now = new Date("2026-12-07T10:00:20Z");
    const window = minuteWindow(now);
    expect(await limiter.hit("k1", 2, window, now)).toMatchObject({ allowed: true, count: 1 });
    expect(await limiter.hit("k1", 2, window, now)).toMatchObject({ allowed: true, count: 2 });
    expect(await limiter.hit("k1", 2, window, now)).toEqual({ allowed: false, count: 3, retryAfterSec: 40 });
  });

  it("starts again in the next window", async () => {
    const later = new Date("2026-12-07T10:01:05Z");
    expect(await limiter.hit("k1", 2, minuteWindow(later), later)).toMatchObject({ allowed: true, count: 1 });
  });

  it("fails open when the database is unreachable", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = createLimiter((() => Promise.reject(new Error("down"))) as unknown as postgres.Sql);
    const now = new Date();
    expect(await broken.hit("k", 1, minuteWindow(now), now)).toEqual({ allowed: true, count: 0, retryAfterSec: 0 });
    error.mockRestore();
  });

  it("prunes windows that started before the cutoff, keeping newer ones", async () => {
    expect(await limiter.prune(new Date("2026-12-07T10:01:00Z"))).toBe(1);
    const now = new Date("2026-12-07T10:01:05Z");
    expect(await limiter.hit("k1", 2, minuteWindow(now), now)).toMatchObject({ count: 2 });
  });

  it("a day window runs from Manila midnight to the next", () => {
    expect(manilaDayWindow(new Date("2026-11-30T15:59:00Z")).start).toEqual(new Date("2026-11-29T16:00:00Z"));
    expect(manilaDayWindow(new Date("2026-11-30T16:00:00Z"))).toEqual({
      start: new Date("2026-11-30T16:00:00Z"), end: new Date("2026-12-01T16:00:00Z"),
    });
  });
});
