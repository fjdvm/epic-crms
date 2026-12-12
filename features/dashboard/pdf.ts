import {
  change, createBrandedPdf, manilaDate as date, manilaTimestamp as timestamp, pesos, percentChange,
  type BrandedPdf, type Kpi, type Row, type TableSpec, type Tone,
} from "@/lib/export/pdf-template";

import { BUYERS_CARD_NOTE, buyersCounted, NO_ORDERS_STAGE_LABEL, PAYMENT_NOTE, STAGES_NOTE } from "./count-notes";
import type { DashboardFigures, Widget } from "./figures";
import type { Attention } from "./attention";
import { PERIOD_LABELS, type Period, type PeriodPreset, type Span } from "./period";

export const span = ({ start, end }: Span) => `${date.format(start)} – ${date.format(new Date(end.getTime() - 1))}`;
const share = (value: number | null) => value === null ? "—" : `${(value * 100).toFixed(1)}%`;
const COULD_NOT_LOAD = "Couldn't load";

/** The PDF renders only the permitted figures returned by the shared loader; it never queries data. */
export async function dashboardPdf(
  figures: DashboardFigures,
  { period, preset, now, preparedBy }: { period: Period; preset: PeriodPreset; now: Date; preparedBy?: string },
): Promise<Buffer> {
  const pdf = await createBrandedPdf({ title: "Dashboard Summary", subtitle: [span(period), "Philippine Time (UTC+8)"], now });
  drawDashboard(pdf, figures, { period, periodLabel: PERIOD_LABELS[preset], now, preparedBy });
  return pdf.finish();
}

/** The Summary's body, drawn into a document another report owns (Settings › Reports joins it with AI insights). */
export function drawDashboard(
  pdf: BrandedPdf,
  figures: DashboardFigures,
  { period, periodLabel, now, preparedBy, meta = true }: { period: Period; periodLabel: string; now: Date; preparedBy?: string; meta?: boolean },
): void {
  const { line, section, table } = pdf;

  if (meta) pdf.meta([
    { label: "Period", value: periodLabel },
    { label: "Compared with", value: span(period.previous) },
    ...(preparedBy ? [{ label: "Prepared by", value: preparedBy }] : []),
    { label: "Generated", value: timestamp.format(now) },
  ]);

  // The figure cards: the first four period figures that loaded.
  const cards: Kpi[] = [];
  const card = <T>(label: string, widget: Widget<T> | undefined, value: (v: T) => number | null, format: (n: number) => string) => {
    if (!widget?.ok) return;
    const current = value(widget.current);
    const previous = value(widget.previous);
    cards.push({
      label, value: current === null ? "—" : format(current),
      ...(current !== null && previous !== null
        ? { change: percentChange(current, previous), note: `vs previous period (${format(previous)})` }
        : { note: "vs previous period (—)" }),
    });
  };
  card("Sales", figures.sales, (v) => v, pesos);
  card("Orders placed", figures.orders, (v) => v.placed, String);
  card("Average order", figures.averageOrder, (v) => v, pesos);
  card("Returning Buyers", figures.returningBuyers, (v) => v.share === null ? null : v.share * 100, (n) => `${n.toFixed(1)}%`);
  card("Average rating", figures.averageRating, (v) => v.average, (n) => n.toFixed(1));
  card("New Customers", figures.newCustomers, (v) => v, String);
  pdf.kpis(cards.slice(0, 4));

  // 1. The period against the previous one, as the Sales Report's summary.
  const summary: Row[] = [];
  const compare = <T>(label: string, widget: Widget<T> | undefined, value: (v: T) => number | null, format: (n: number) => string, display?: (v: T) => string) => {
    if (!widget) return;
    if (!widget.ok) { summary.push({ cells: [label, COULD_NOT_LOAD, "", "", ""], tones: [null, "muted"] }); return; }
    const current = value(widget.current);
    const previous = value(widget.previous);
    const shown = (v: T, n: number | null) => display ? display(v) : n === null ? "—" : format(n);
    const delta = current !== null && previous !== null ? change(current, previous, format) : { text: "—", tone: null as Tone };
    const percent = current !== null && previous !== null ? percentChange(current, previous) : { text: "—", tone: null as Tone };
    summary.push({
      cells: [label, shown(widget.current, current), shown(widget.previous, previous), delta.text, percent.text],
      tones: [null, null, null, delta.tone, percent.tone],
    });
  };
  compare("Sales", figures.sales, (v) => v, pesos);
  compare("Orders placed", figures.orders, (v) => v.placed, String);
  compare("Orders counted in Sales", figures.orders, (v) => v.counted, String);
  compare("Average order", figures.averageOrder, (v) => v, pesos);
  compare("Returning Buyers", figures.returningBuyers, (v) => v.share === null ? null : v.share * 100, (n) => `${n.toFixed(1)}%`);
  compare("Average rating", figures.averageRating, (v) => v.average, (n) => n.toFixed(1),
    (v) => v.average === null ? "No Feedback yet" : `${v.average.toFixed(1)} (${v.count} Feedback)`);
  compare("New Customers", figures.newCustomers, (v) => v, String);
  if (summary.length > 0) {
    section("Summary", "This period against the previous period of the same length");
    table(["Particulars", "This period", "Previous period", "Change", "% Change"], summary,
      { widths: [0.3, 0.2, 0.2, 0.15, 0.15], right: [1, 2, 3, 4] });
    const buyers = figures.returningBuyers;
    if (buyers?.ok) line(`Returning Buyers: ${share(buyers.current.share)} (${buyersCounted(buyers.current.buyers)}).`, true);
  }

  const failed = (title: string, widget: { ok: boolean } | undefined) => {
    if (!widget) return true;
    if (widget.ok) return false;
    section(title);
    line(`${COULD_NOT_LOAD} - this section is unavailable in this export.`, true);
    return true;
  };

  const queueLabels: Record<keyof Attention, string> = {
    deliveryFees: "Delivery fees to quote", overdueOrders: "Orders Overdue to confirm", cancelRequests: "Cancel requests to decide",
    ordersToPack: "Orders to pack", codToCollect: "COD to collect", openTickets: "Open Tickets",
    returns: "Returns to decide", lowFeedback: "Low Feedback to review",
  };
  const attention = figures.attention;
  if (attention && Object.keys(attention).length > 0) {
    const rows: Row[] = [];
    for (const key of Object.keys(queueLabels) as (keyof Attention)[]) {
      const queue = attention[key];
      if (!queue) continue;
      const title = queueLabels[key];
      if (!queue.ok) { rows.push({ cells: [title, COULD_NOT_LOAD, "", ""], tones: [null, "muted"] }); continue; }
      const detail = "centavos" in queue ? pesos(queue.centavos) : "overdue" in queue ? `${queue.overdue} Overdue` : "—";
      const overdue = "overdue" in queue && queue.overdue > 0;
      const oldest = queue.oldest
        ? `${Math.max(0, Math.floor((now.getTime() - queue.oldest.getTime()) / 3_600_000))} hours (since ${timestamp.format(queue.oldest)})`
        : "—";
      rows.push({ cells: [title, String(queue.count), detail, oldest], tones: [null, queue.count === 0 ? "muted" : null, overdue ? "warn" : detail === "—" ? "muted" : null, "muted"] });
    }
    section("Needs attention", "As of generation time, Philippine Time");
    table(["Queue", "Waiting", "Detail", "Oldest waiting"], rows, { widths: [0.34, 0.12, 0.18, 0.36], right: [1, 2] });
  }

  const monthlySales = figures.monthlySales;
  if (!failed("Sales - last six months", monthlySales) && monthlySales?.ok) {
    const total = monthlySales.months.reduce((sum, month) => sum + month.sales, 0);
    section("Sales - last six months", "Philippine calendar months; the current month so far");
    table(["Month", "Sales", "% of six months"], [
      ...monthlySales.months.map((month) => {
        return [`${month.label}${month.soFar ? " (so far)" : ""}`, pesos(month.sales), total > 0 ? `${((month.sales / total) * 100).toFixed(1)}%` : "—"];
      }),
      { cells: ["Total", pesos(total), total > 0 ? "100.0%" : "—"], style: "total" as const },
    ], { widths: [0.4, 0.3, 0.3], right: [1, 2] });
  }

  const best = figures.bestSellers;
  if (!failed("Best-selling products", best) && best?.ok) {
    section("Best-selling products", "Sales by product in this period");
    if (best.products.length === 0) line("No Orders in this period", true);
    else {
      const total = best.products.reduce((sum, product) => sum + product.sales, best.remainder.sales);
      table(["Product", "Units", "Sales", "% of Sales"], [
        ...best.products.map((product) => [product.productName, String(product.units), pesos(product.sales), share(product.share)]),
        ["Other products and Delivery fees", "", pesos(best.remainder.sales), share(best.remainder.share)],
        { cells: ["Total", String(best.products.reduce((sum, product) => sum + product.units, 0)), pesos(total), "100.0%"], style: "total" },
      ], { widths: [0.46, 0.14, 0.22, 0.18], right: [1, 2, 3] });
    }
  }

  const buyers = figures.monthlyBuyers;
  if (!failed("New vs returning Buyers - last six months", buyers) && buyers?.ok) {
    section("New vs returning Buyers - last six months", BUYERS_CARD_NOTE);
    if (buyers.months.length === 0) line("No Orders in this period", true);
    else table(["Month", "New", "Returning", "Returning share"],
      buyers.months.map((month) => [`${month.label}${month.soFar ? " (so far)" : ""}`, String(month.new), String(month.returning), share(month.share)]),
      { widths: [0.4, 0.18, 0.18, 0.24], right: [1, 2, 3] });
  }

  // How customers pay and Customers by Stage sit side by side, like the Sales Report's channel and payment tables.
  const sideBySide: (TableSpec & { title: string; description?: string })[] = [];
  const payment = figures.paymentAndReceiving;
  if (!failed("How customers pay", payment) && payment?.ok) {
    const labels: Record<string, string> = { qrph: "QR Ph", gcash: "GCash", maya: "Maya", "bank-transfer": "Bank transfer", "cash-on-delivery": "Cash on Delivery" };
    const rows = payment.payment;
    sideBySide.push({
      title: "How customers pay", description: PAYMENT_NOTE, head: ["Payment method", "Orders", "Sales"], widths: [0.44, 0.2, 0.36], right: [1, 2],
      rows: rows.length === 0 ? [{ cells: ["No Orders in this period", "", ""], tones: ["muted"] }] : [
        ...rows.map((row) => [labels[row.method] ?? row.method, String(row.orders), pesos(row.sales)]),
        { cells: ["Total", String(rows.reduce((sum, row) => sum + row.orders, 0)), pesos(rows.reduce((sum, row) => sum + row.sales, 0))], style: "total" },
      ],
    });
  }
  const stages = figures.customersByStage;
  if (!failed("Customers by Stage", stages) && stages?.ok) {
    const labels = { new: NO_ORDERS_STAGE_LABEL, "first-order": "First order", repeat: "Repeat", "at-risk": "At risk", lost: "Lost" };
    const keys = Object.keys(labels) as (keyof typeof labels)[];
    sideBySide.push({
      title: "Customers by Stage", description: STAGES_NOTE, head: ["Stage", "Customers"], widths: [0.6, 0.4], right: [1],
      rows: [
        ...keys.map((key) => [labels[key], String(stages.counts[key])]),
        { cells: ["Total", String(keys.reduce((sum, key) => sum + stages.counts[key], 0))], style: "total" },
      ],
    });
  }
  if (sideBySide.length === 2) pdf.pair(sideBySide[0], sideBySide[1]);
  else for (const spec of sideBySide) { section(spec.title, spec.description); table(spec.head, spec.rows, spec); }

  const customers: Row[] = [];
  const atRisk = figures.atRisk;
  if (atRisk) customers.push(atRisk.ok ? ["At risk Customers", String(atRisk.count)] : { cells: ["At risk Customers", COULD_NOT_LOAD], tones: [null, "muted"] });
  const leads = figures.unverifiedLeads;
  if (leads) customers.push(leads.ok ? ["Unverified Leads (separate from Customers)", String(leads.count)] : { cells: ["Unverified Leads", COULD_NOT_LOAD], tones: [null, "muted"] });
  if (customers.length > 0) {
    section("Customers to follow up", "As of today");
    table(["Particulars", "Count"], customers, { widths: [0.75, 0.25], right: [1] });
  }

  if (!Object.values(figures).some((widget) => widget && Object.keys(widget).length > 0)) {
    line("Your Modules do not include any data the Dashboard summarises.", true);
  }
}
