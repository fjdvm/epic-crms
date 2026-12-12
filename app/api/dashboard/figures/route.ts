import { loadCachedAnalytics, PERIOD_WIDGETS, type PeriodWidgets } from "@/features/dashboard/figures";
import { DASHBOARD_PRESETS, resolvePeriod } from "@/features/dashboard/period";
import { DASHBOARD_DATA_MODULES, DASHBOARD_MODULE } from "@/lib/portal/config";
import { heldModules, requireModule } from "@/lib/portal/staff";
import { ticketsDatabase } from "@/lib/tickets-db";

export const runtime = "nodejs";

/** The period widgets for one preset, so the Dashboard can switch periods without a page render. Read-only. */
export async function GET(request: Request) {
  await requireModule(DASHBOARD_MODULE);
  const raw = new URL(request.url).searchParams.get("period");
  const preset = DASHBOARD_PRESETS.find((preset) => preset === raw) ?? "7-days";
  const now = new Date();
  const period = resolvePeriod(preset, now);
  const modules = await heldModules(DASHBOARD_DATA_MODULES);
  const widgets = await loadCachedAnalytics(ticketsDatabase, { period, modules, now });
  // Wait only on the period widgets; the chart and stage counts are not part of a period switch.
  const figures: PeriodWidgets = Object.fromEntries(await Promise.all(
    PERIOD_WIDGETS.filter((key) => widgets[key]).map(async (key) => [key, await widgets[key]]),
  ));

  return Response.json(figures, { headers: { "Cache-Control": "private, no-store" } });
}
