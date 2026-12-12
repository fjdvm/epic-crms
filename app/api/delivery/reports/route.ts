import { PERIOD_PRESETS, resolvePeriod } from "@/features/dashboard/period";
import { loadFulfilmentReport, mayReadFulfilmentReport } from "@/features/reports/fulfilment-report";
import { FULFILMENT_MODULE } from "@/lib/portal/config";
import { requireModule } from "@/lib/portal/staff";
import { ticketsDatabase } from "@/lib/tickets-db";

export const runtime = "nodejs";

/** One period's Delivery report, so the page can switch periods without a page render. Read-only; Managers only. */
export async function GET(request: Request) {
  const staff = await requireModule(FULFILMENT_MODULE);
  if (!mayReadFulfilmentReport(staff.role)) return Response.json({ ok: false, reason: "forbidden" }, { status: 403 });

  const raw = new URL(request.url).searchParams.get("period");
  const preset = PERIOD_PRESETS.find((preset) => preset === raw) ?? "7-days";
  const report = await loadFulfilmentReport(ticketsDatabase, { role: staff.role, period: resolvePeriod(preset, new Date()) });

  return Response.json(report, { headers: { "Cache-Control": "private, no-store" } });
}
