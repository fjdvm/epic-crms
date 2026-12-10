import { NextResponse, type NextRequest } from "next/server";
import { devBypassEnabled } from "@/lib/portal/dev-bypass";
import { SESSION_COOKIE, SIGNING_IN_PATH } from "@/lib/portal/config";
import { legacyHostRedirect } from "@/lib/portal/legacy-host";
import { checkBurst, isRateLimitTarget } from "@/lib/rate-limit/burst";
import { getLimiter } from "@/lib/rate-limit/limiter";

/** The 429 to send when this API call or Server Action is over its burst limit; null otherwise, or when the limiter can't run. */
async function burstLimited(request: NextRequest): Promise<Response | null> {
  if (!isRateLimitTarget(request.nextUrl.pathname, request.headers)) return null;
  try {
    return await checkBurst({ headers: request.headers, session: request.cookies.get(SESSION_COOKIE)?.value }, getLimiter());
  } catch (error) {
    console.error("Rate limiter unavailable; allowing the request", error);
    return null;
  }
}

export async function proxy(request: NextRequest) {
  const moved = legacyHostRedirect(request);
  if (moved) return moved;

  const { pathname, search } = request.nextUrl;
  const returnTo = `${pathname}${search}`;

  if (!devBypassEnabled() && !request.cookies.get(SESSION_COOKIE)?.value) {
    const signingIn = new URL(SIGNING_IN_PATH, request.url);
    signingIn.searchParams.set("returnTo", returnTo);

    return NextResponse.redirect(signingIn);
  }

  // Requests with no session cookie were sent to sign-in above, so they never reach the counter.
  const limited = await burstLimited(request);
  if (limited) return limited;

  const headers = new Headers(request.headers);
  headers.set("x-return-to", returnTo);

  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/((?!_next/|api/health|api/ready$|api/portal/|api/payment-methods$|api/notifications/sync|api/notifications/signal|api/internal/ims-stock$|api/internal/pos-sales$|api/cron/|sign-in-error|signing-in|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
