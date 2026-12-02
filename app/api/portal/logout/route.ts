import { NextResponse, type NextRequest } from "next/server";
import { auditSignOut } from "@/lib/portal/access-audit";
import { devBypassEnabled } from "@/lib/portal/dev-bypass";
import { SESSION_COOKIE, portalConfig } from "@/lib/portal/config";

export const dynamic = "force-dynamic";

/**
 * Sends the browser to the Portal's logout, which ends the one central session for every
 * System in this browser and lands on the Portal login. POST so a link or image cannot sign
 * someone out. The Portal's logout address is proposed, not yet part of its handoff contract.
 * The sign-out is recorded first (bounded, best effort: it never keeps anyone signed in).
 */
export async function POST(request: NextRequest) {
  const handle = request.cookies.get(SESSION_COOKIE)?.value;
  if (handle) await auditSignOut(handle);
  // With the dev bypass there is no Portal session to end.
  const response = devBypassEnabled()
    ? new NextResponse(null, { status: 303, headers: { location: "/" } })
    : NextResponse.redirect(portalConfig().logoutUrl, 303);
  response.cookies.delete(SESSION_COOKIE);

  return response;
}
