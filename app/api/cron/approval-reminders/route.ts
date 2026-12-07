import { NextResponse, type NextRequest } from "next/server";

import { approvals } from "@/features/approvals/server";
import { currentApprovalReminderHours } from "@/features/settings/automatic-checks-server";
import { cronAuthorised } from "@/lib/cron-auth";
import { reportLiveError } from "@/lib/error-monitor";

export const dynamic = "force-dynamic";

/**
 * Approval still waiting (#918): one reminder to every Manager-level Role for each request nobody has decided within the
 * Commerce Settings → Automatic checks hours (4 by default). A scheduler calls it with `Authorization: Bearer $CRON_SECRET`;
 * each request is reminded once and never again.
 */
export async function GET(request: NextRequest) {
  if (!cronAuthorised(request.headers.get("authorization"))) return new NextResponse(null, { status: 401 });

  try {
    const hours = await currentApprovalReminderHours();
    if (hours === null) return NextResponse.json({ reminded: 0, off: true });
    const workflow = approvals();
    const reminded = await workflow.remindWaiting(hours);
    // Reminders queued earlier whose delivery failed are retried here too.
    await workflow.deliverNotices();
    return NextResponse.json({ reminded });
  } catch (error) {
    console.error("The approval reminder run failed", error);
    await reportLiveError("cron:approval-reminders", error);

    return NextResponse.json({ error: "approval reminder run failed" }, { status: 500 });
  }
}
