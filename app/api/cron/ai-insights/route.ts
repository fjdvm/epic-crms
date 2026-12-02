import { NextResponse, type NextRequest } from "next/server";

import { runInsights } from "@/features/ai-insights/run";
import { cronAuthorised } from "@/lib/cron-auth";
import { crmsDatabase } from "@/lib/crms-db";
import { database } from "@/lib/db";
import { recordAudit } from "@/lib/audit-trail";
import { reportLiveError } from "@/lib/error-monitor";
import { gatewayAuditTrail } from "@/lib/gateway";
import { DASHBOARD_MODULE } from "@/lib/portal/config";

export const dynamic = "force-dynamic";
// Reads both periods and asks a model to word each (complaint themes and notes), one after another.
export const maxDuration = 300;

/**
 * The AI insights morning run, at 6:00 am Philippine time, by the GitHub Actions workflow in
 * .github/workflows/ai-insights.yml, which sends `Authorization: Bearer $CRON_SECRET`. The only caller that ever makes
 * AI insights ask a model. Called by a scheduler, not a browser, so it is outside the Portal session.
 */
export async function GET(request: NextRequest) {
  if (!cronAuthorised(request.headers.get("authorization"))) return new NextResponse(null, { status: 401 });

  try {
    const runs = await runInsights({ source: database(), crms: crmsDatabase() });
    // #841: the morning run is the one place AI insights ask a model, so each run is recorded (failures already are, as system.error).
    const day = new Date().toISOString().slice(0, 10);
    await recordAudit(gatewayAuditTrail, {
      module: DASHBOARD_MODULE, action: "ai_insight.run", outcome: "success",
      actor: { type: "process", id: "ai-insights", display_name: "AI insights" },
      target: { type: "ai_insights", id: day, display_name: `AI insights for ${day}` },
      description: "The scheduled AI insights run finished.", occurred_at: new Date().toISOString(),
      metadata: { runs: Array.isArray(runs) ? runs.length : runs }, operationId: `ai-insights:${day}:${Date.now()}`,
    });
    return NextResponse.json({ runs });
  } catch (error) {
    console.error("Scheduled AI insights run failed", error);
    await reportLiveError("cron:ai-insights", error);
    return NextResponse.json({ error: "run failed" }, { status: 500 });
  }
}
