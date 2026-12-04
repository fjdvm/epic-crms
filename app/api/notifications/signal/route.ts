import { timingSafeEqual } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { crmsDatabase } from "@/lib/crms-db";
import { signalNotifications } from "@/features/notifications/signal";
import { syncNotifications, syncNotificationCopies } from "@/features/notifications/sync";
import { startIdRead } from "@/features/senior-pwd/id-read-start";
import { nudgeStaff } from "@/features/notifications/staff-live";
import { sweepAutoReplies } from "@/features/tickets/auto-reply-server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function POST(request: NextRequest) {
  const secret = process.env.CREOMS_SIGNAL_SECRET;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  if (!secret || secret.length < 32 || given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    return new NextResponse(null, { status: 401 });
  }
  // Read any newly sent Senior/PWD ID in the background, while its photo is still there; this never waits and never changes the reply.
  startIdRead();
  // A Customer Message may need the AI while the team is away (#881); answered after this reply, never blocking it.
  after(() => sweepAutoReplies());
  // Ignore every body field and query parameter: signals cannot manufacture or select events.
  try {
    const result = await signalNotifications(crmsDatabase(), () => syncNotifications({ copies: false }), nudgeStaff);
    if (!result.coalesced) await syncNotificationCopies();
    return NextResponse.json({ accepted: true, coalesced: result.coalesced }, { status: 202 });
  } catch (error) {
    console.error("Staff signal sync failed", error);
    return NextResponse.json({ error: "sync unavailable" }, { status: 503 });
  }
}
