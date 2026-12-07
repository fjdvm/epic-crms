import { createHash } from "node:crypto";

import { minuteWindow, type Limiter } from "./limiter";
import type { RateLimitScope } from "./notice";

/** Requests a minute one signed-in person may make to the API and Server Actions. */
export const SESSION_BURST_LIMIT = 60;
/** Requests a minute one IP may make: higher, so a whole store on one connection still works. */
export const IP_BURST_LIMIT = 300;

/** Called by other systems with their own credentials, by the platform, or during sign-in: never limited. */
const unlimitedPrefixes = ["/api/cron/", "/api/internal/", "/api/portal/", "/api/notifications/sync", "/api/notifications/signal"];
const unlimitedPaths = ["/api/health", "/api/ready", "/api/payment-methods"];

/** Every `/api` route except the ones other systems call, plus every Server Action (a POST with a `Next-Action` header). */
export function isRateLimitTarget(pathname: string, headers: Headers): boolean {
  if (headers.has("next-action")) return true;
  if (!pathname.startsWith("/api/")) return false;
  return !unlimitedPaths.includes(pathname) && !unlimitedPrefixes.some((prefix) => pathname.startsWith(prefix));
}

/** The client's IP as Azure's ingress saw it: the last `x-forwarded-for` hop, which a client cannot forge. */
export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

export function rateLimitedResponse(scope: RateLimitScope, retryAfter: number, extra: Record<string, unknown> = {}): Response {
  return Response.json(
    { error: "rate_limited", scope, retryAfter, ...extra },
    { status: 429, headers: { "Retry-After": String(retryAfter), "Cache-Control": "private, no-store" } },
  );
}

const hashed = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

/**
 * Counts one request against its session and its IP. Returns the 429 to send when either is over its limit, or null.
 * Session tokens are hashed so no usable token is ever stored.
 */
export async function checkBurst(
  input: { headers: Headers; session?: string },
  limiter: Limiter,
  now = new Date(),
): Promise<Response | null> {
  const window = minuteWindow(now);
  const [ip, session] = await Promise.all([
    limiter.hit(`burst:ip:${clientIp(input.headers)}`, IP_BURST_LIMIT, window, now),
    input.session ? limiter.hit(`burst:session:${hashed(input.session)}`, SESSION_BURST_LIMIT, window, now) : undefined,
  ]);
  const blocked = [ip, session].find((result) => result && !result.allowed);
  return blocked ? rateLimitedResponse("burst", blocked.retryAfterSec) : null;
}
