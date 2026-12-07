import postgres from "postgres";

/** A fixed counting window. Every request in it adds one to its key's count. */
export type Window = { start: Date; end: Date };
export type HitResult = { allowed: boolean; count: number; retryAfterSec: number };

export type Limiter = {
  /** Counts one request for `key` in `window`; allowed while the count stays at or under `limit`. Never throws. */
  hit(key: string, limit: number, window: Window, now?: Date): Promise<HitResult>;
  /** Deletes windows that started before `startedBefore`; returns how many. Pass a cutoff older than the longest window. */
  prune(startedBefore: Date): Promise<number>;
};

const MINUTE_MS = 60_000;
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Rows older than this are never read again: the longest window is one day. */
export const RATE_LIMIT_RETENTION_MS = 2 * DAY_MS;

export function minuteWindow(now: Date): Window {
  const start = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS;
  return { start: new Date(start), end: new Date(start + MINUTE_MS) };
}

/** The Philippine day (UTC+8, no daylight saving) that contains `now`. */
export function manilaDayWindow(now: Date): Window {
  const start = Math.floor((now.getTime() + MANILA_OFFSET_MS) / DAY_MS) * DAY_MS - MANILA_OFFSET_MS;
  return { start: new Date(start), end: new Date(start + DAY_MS) };
}

/**
 * Counts requests in `crms.api_rate_limits` so every replica shares the count. One upsert per hit, so parallel requests
 * can't pass the limit. A database fault lets the request through: the limiter must never take CREOMS down.
 */
export function createLimiter(sql: postgres.Sql): Limiter {
  return {
    async hit(key, limit, window, now = new Date()) {
      try {
        const [row] = await sql<{ count: number }[]>`
          insert into crms.api_rate_limits (key, window_start, count) values (${key}, ${window.start}, 1)
          on conflict (key, window_start) do update set count = crms.api_rate_limits.count + 1
          returning count`;
        const count = Number(row.count);
        if (count <= limit) return { allowed: true, count, retryAfterSec: 0 };
        return { allowed: false, count, retryAfterSec: Math.max(1, Math.ceil((window.end.getTime() - now.getTime()) / 1000)) };
      } catch (error) {
        console.error("Rate limiter unavailable; allowing the request", error);
        return { allowed: true, count: 0, retryAfterSec: 0 };
      }
    },
    async prune(startedBefore) {
      const rows = await sql`delete from crms.api_rate_limits where window_start < ${startedBefore} returning 1`;
      return rows.length;
    },
  };
}

let shared: Limiter | undefined;

/**
 * The app's limiter, on its own small pool so counting never waits behind the app's `crms` queries. Throws when
 * CREOMS_WRITER_DATABASE_URL is not set; callers treat that as "allow".
 */
export function getLimiter(): Limiter {
  if (shared) return shared;
  const url = process.env.CREOMS_WRITER_DATABASE_URL;
  if (!url) throw new Error("CREOMS_WRITER_DATABASE_URL is not set; see .env.example");
  shared = createLimiter(postgres(url, { max: 2, idle_timeout: 20 }));
  return shared;
}
