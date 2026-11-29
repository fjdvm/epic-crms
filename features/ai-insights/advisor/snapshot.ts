import { maskText } from "@/features/tickets/ai-text";
import { ORDERS_MODULE, PAYMENTS_MODULE, TICKETS_MODULE } from "@/lib/portal/config";

import { loadNowFacts, type Sources } from "../facts";
import { AI_INSIGHTS_MODULES, type PeriodDays, type ProductFigures } from "../insights";
import { loadLatestRun, type InsightRun } from "../run";
import { visibleStats } from "../view-model";

/** The most the snapshot may be, so a question never sends the model more than this. */
export const SNAPSHOT_MAX = 12_000;
const TOP_PRODUCTS = 10;

type NowFacts = Awaited<ReturnType<typeof loadNowFacts>>;

const STAT_LABELS: Record<string, string> = {
  orders: "Orders", lateOrFailed: "Late or failed deliveries", returns: "Returns", openTickets: "Open tickets", stockWatch: "Stock to watch", rating: "Average rating",
};
// Words, not "2026-11-30": the phone-number mask would hide a dashed date.
const DATE = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", weekday: "short", day: "numeric", month: "short", year: "numeric" });
const dayLabel = (at: Date) => DATE.format(at);
const peso = (centavos: number) => `₱${(centavos / 100).toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;

function topProducts(products: ProductFigures[] | null, limit: number): string[] {
  return (products ?? [])
    .filter((p) => p.scope === "all" && p.size === null)
    .sort((a, b) => b.units - a.units || a.product.localeCompare(b.product))
    .slice(0, limit)
    .map((p) => `- ${p.product}: ${p.units} sold (${p.previousUnits} the period before), ${peso(p.value)}, ${p.orders} orders` +
      (p.ratings ? `, rated ${(p.ratingTotal / p.ratings).toFixed(1)} from ${p.ratings}` : ""));
}

function period(days: PeriodDays, run: InsightRun | null, modules: readonly string[], products: number): string {
  const head = `## Last ${days} days`;
  if (!run) return `${head}\nNo AI insights run yet for this period.`;
  const lines = [head, `Updated ${dayLabel(new Date(run.createdAt))}. ${run.orders} orders${run.enoughData ? "" : " (too few for the AI insight rules)"}.`];
  if (run.summary) lines.push(`AI summary: ${run.summary}`);
  const stats = visibleStats(run.stats, modules);
  const figures = Object.entries(stats).filter(([, s]) => s.value !== null).map(([k, s]) => `- ${STAT_LABELS[k] ?? k}: ${s.value} (${s.note})`);
  if (figures.length) lines.push("Figures:", ...figures);
  const cards = run.insights.filter((i) => modules.includes(i.module))
    .map((i) => `- [${i.priority}] ${i.headline}. Next: ${i.ai ?? i.nextStep} Link: ${i.action.href}`);
  if (cards.length) lines.push("Insight cards:", ...cards);
  if (modules.includes(ORDERS_MODULE) && products > 0) {
    const top = topProducts(run.products, products);
    if (top.length) lines.push("Top products:", ...top);
  }
  return lines.join("\n");
}

function rightNow(now: NowFacts | null, modules: readonly string[]): string {
  const lines = ["## Right now"];
  if (now?.stock && modules.includes(ORDERS_MODULE))
    lines.push(now.stock.length
      ? `Stock running out within 5 days:\n${now.stock.map((s) => `- ${s.name}: ${s.available} left, ${s.soldPerDay} sold a day, about ${s.daysLeft} days left`).join("\n")}`
      : "No stock running out within 5 days.");
  if (now?.expiring && modules.includes(PAYMENTS_MODULE))
    lines.push(`Unpaid online orders cancelling within 24 hours: ${now.expiring.orders} (${peso(now.expiring.value)})` +
      (now.expiring.orderIds.length ? `, orders ${now.expiring.orderIds.map((id) => `#${id} (/orders/${id})`).join(", ")}` : ""));
  if (now?.sla && modules.includes(TICKETS_MODULE))
    lines.push(`Tickets: ${now.sla.open} open, ${now.sla.atRisk} close to the first-reply target, ${now.sla.breaching} past it` +
      (now.sla.ticketIds.length ? ` (${now.sla.ticketIds.map((id) => `/tickets/${id}`).join(", ")})` : ""));
  if (lines.length === 1) lines.push("Nothing to show for your Modules.");
  return lines.join("\n");
}

/** The shop as of today, for the Advisor's system prompt: only what this person's Modules show, masked and capped. */
export function buildSnapshot({ runs, now, modules, today }: {
  runs: { 7: InsightRun | null; 30: InsightRun | null }; now: NowFacts | null; modules: readonly string[]; today: string;
}): string {
  const scrub = maskText();
  // Fewer 30-day products first, then fewer 7-day ones, until it fits.
  for (const [week, month] of [[TOP_PRODUCTS, TOP_PRODUCTS], [TOP_PRODUCTS, 3], [3, 0], [0, 0]] as const) {
    const text = scrub([`Today is ${today} (Philippine time).`, period(7, runs[7], modules, week), period(30, runs[30], modules, month), rightNow(now, modules)].join("\n\n"));
    if (text.length <= SNAPSHOT_MAX) return text;
  }
  return scrub(`Today is ${today} (Philippine time).\n\n${rightNow(now, modules)}`).slice(0, SNAPSHOT_MAX);
}

/** Loads the stored morning runs and the live facts, then builds the snapshot. A part that fails is left out, never invented. */
export async function loadSnapshot(sources: Sources, modules: readonly string[], now = new Date()): Promise<string> {
  const held = modules.filter((m) => AI_INSIGHTS_MODULES.includes(m));
  const [week, month, facts] = await Promise.all([
    loadLatestRun(sources.crms, 7).catch(() => null),
    loadLatestRun(sources.crms, 30).catch(() => null),
    loadNowFacts(sources, now).catch(() => null),
  ]);
  return buildSnapshot({ runs: { 7: week, 30: month }, now: facts, modules: held, today: dayLabel(now) });
}
