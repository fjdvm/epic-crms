import { NextResponse, type NextRequest } from "next/server";

import { nudgeStaff } from "@/features/notifications/staff-live";
import { syncNotificationCopies } from "@/features/notifications/sync";
import { syncUnusualActivityAlerts } from "@/features/notifications/unusual-activity-events";
import { cronAuthorised } from "@/lib/cron-auth";
import { crmsDatabase } from "@/lib/crms-db";
import { database } from "@/lib/db";
import { reportLiveError } from "@/lib/error-monitor";

export const dynamic = "force-dynamic";

/**
 * Unusual activity alerts (#921), every 15 minutes by .github/workflows/unusual-activity.yml with
 * `Authorization: Bearer $CRON_SECRET`: a server schedule, not UI polling. Runs the Dashboard's fixed rules with no AI
 * step, raises an alert for each new or worse card, and sends its email copies. AI insights are never emailed; the AI
 * "why / what to do" is still made only when a person opens the Dashboard.
 */
export async function GET(request: NextRequest) {
  if (!cronAuthorised(request.headers.get("authorization"))) return new NextResponse(null, { status: 401 });

  try {
    const result = await syncUnusualActivityAlerts(crmsDatabase(), database());
    if (result.created > 0) {
      await nudgeStaff().catch((error) => console.error("Staff nudge failed; the bell refreshes on reconnect", error));
    }
    // Sends the new alerts' emails, and retries any earlier email copy that failed.
    await syncNotificationCopies();
    return NextResponse.json({ created: result.created, unavailable: result.unavailable });
  } catch (error) {
    console.error("The Unusual activity run failed", error);
    await reportLiveError("cron:unusual-activity", error);
    return NextResponse.json({ error: "unusual activity run failed" }, { status: 500 });
  }
}
