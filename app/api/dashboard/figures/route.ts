import { loadCachedAnalytics, PERIOD_WIDGETS, type PeriodWidgets } from "@/features/dashboard/figures";
import { parsePeriodKey } from "@/features/dashboard/period";
import { DASHBOARD_DATA_MODULES, DASHBOARD_MODULE } from "@/lib/portal/config";
import { heldModules, requireModule } from "@/lib/portal/staff";
import { ticketsDatabase } from "@/lib/tickets-db";

export const runtime = "nodejs";

/** The period widgets for one preset, so the Dashboard can switch periods without a page render. Read-only. */
export async function GET(request: Request) {
  await requireModule(DASHBOARD_MODULE);
  const raw = new URL(request.url).searchParams.get("period");
  const now = new Date();
  const period = parsePeriodKey(raw, now, 7);
  const modules = await heldModules(DASHBOARD_DATA_MODULES);
  const widgets = await loadCachedAnalytics(ticketsDatabase, { period, modules, now });
  // Wait only on the period widgets; the chart and stage counts are not part of a period switch.
  const figures: PeriodWidgets = Object.fromEntries(await Promise.all(
    PERIOD_WIDGETS.filter((key) => widgets[key]).map(async (key) => [key, await widgets[key]]),
  ));

  return Response.json(figures, { headers: { "Cache-Control": "private, no-store" } });
}
