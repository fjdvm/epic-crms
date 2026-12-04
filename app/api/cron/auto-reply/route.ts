import { NextResponse, type NextRequest } from "next/server";

import { cronAuthorised } from "@/lib/cron-auth";
import { crmsDatabase } from "@/lib/crms-db";
import { reportLiveError } from "@/lib/error-monitor";
import { ensureHolidays } from "@/features/management/working-hours";
import { sweepAutoReplies } from "@/features/tickets/auto-reply-server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * The AI auto-reply backstop (#881). The storefront's signal starts a sweep the moment a Customer writes, and a sweep
 * that leaves a Message to Staff during working hours sets one wake-up for when it is due; this scheduled run catches
 * any signal or wake-up that was lost (a restart), and fetches the year's holidays when they are missing. Called with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: NextRequest) {
  if (!cronAuthorised(request.headers.get("authorization"))) return new NextResponse(null, { status: 401 });
  try {
    await ensureHolidays(crmsDatabase()).catch((error) => console.error("Holidays could not be refreshed", error));
    const result = await sweepAutoReplies();
    if (!result) return NextResponse.json({ error: "auto-reply sweep failed" }, { status: 500 });
    return NextResponse.json(result);
  } catch (error) {
    console.error("The auto-reply run failed", error);
    await reportLiveError("cron:auto-reply", error);
    return NextResponse.json({ error: "auto-reply failed" }, { status: 500 });
  }
}
