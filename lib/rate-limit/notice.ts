/**
 * What the rate-limit banner shows. Shared by the server (429 bodies, assistant replies) and the browser, so it imports
 * nothing server-only.
 */
export type RateLimitScope = "burst" | "ai_minute" | "ai_daily" | "ai_unavailable";

export type RateLimitNotice = {
  scope: RateLimitScope;
  /** Seconds until the person can try again. */
  retryAfter?: number;
  /** When a daily limit starts again (ISO time). */
  resetsAt?: string;
};

export const RATE_LIMITED_EVENT = "rate-limited";

const scopes: readonly RateLimitScope[] = ["burst", "ai_minute", "ai_daily", "ai_unavailable"];

/** Tells the banner a limit was hit. Safe to call on the server (does nothing). */
export function announceRateLimit(notice: RateLimitNotice): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<RateLimitNotice>(RATE_LIMITED_EVENT, { detail: notice }));
}

/** The notice a 429 carries: its JSON body when it has one, else a burst notice from `Retry-After`. Null for other statuses. */
export async function noticeFromResponse(response: Response): Promise<RateLimitNotice | null> {
  if (response.status !== 429) return null;
  const header = Number(response.headers.get("retry-after"));
  const body = (await response.clone().json().catch(() => null)) as Partial<RateLimitNotice> | null;
  const scope = body && scopes.includes(body.scope as RateLimitScope) ? (body.scope as RateLimitScope) : "burst";
  const retryAfter = typeof body?.retryAfter === "number" ? body.retryAfter : Number.isFinite(header) && header > 0 ? header : undefined;
  return { scope, retryAfter, resetsAt: typeof body?.resetsAt === "string" ? body.resetsAt : undefined };
}

/** The banner's words. `secondsLeft` is the live countdown. */
export function bannerCopy(notice: RateLimitNotice, secondsLeft: number): string {
  switch (notice.scope) {
    case "burst":
      return `You're going a bit fast. Try again in ${secondsLeft}s.`;
    case "ai_minute":
      return `Too many questions at once. Wait ${secondsLeft}s.`;
    case "ai_daily":
      return "You've used today's questions. They reset at midnight (Manila).";
    case "ai_unavailable":
      return "The assistant is busy right now. You can still send your question to our team.";
  }
}
