import { drawInsights } from "@/features/ai-insights/pdf";
import { AI_INSIGHTS_MODULES, PERIOD_DAYS } from "@/features/ai-insights/insights";
import { loadLatestRun } from "@/features/ai-insights/run";
import { viewerState, visibleInsights } from "@/features/ai-insights/store";
import { visibleStats } from "@/features/ai-insights/view-model";
import { loadDashboardFigures } from "@/features/dashboard/figures";
import { drawDashboard, span } from "@/features/dashboard/pdf";
import { loadTransactions } from "@/features/orders/transactions-load";
import { transactionsPdf } from "@/features/orders/transactions-pdf";
import { currentUnconfirmedHours } from "@/features/settings/automatic-checks-server";
import { readServiceLevels } from "@/features/tickets/service-level-store";
import { crmsDatabase } from "@/lib/crms-db";
import { database } from "@/lib/db";
import { createBrandedPdf, manilaTimestamp, type BrandedPdf } from "@/lib/export/pdf-template";
import type { Staff } from "@/lib/portal/client";
import { DASHBOARD_DATA_MODULES, FEEDBACK_MODULE, ORDERS_MODULE } from "@/lib/portal/config";
import { canSeeAiInsights, heldModules } from "@/lib/portal/staff";
import { ticketsDatabase } from "@/lib/tickets-db";

import type { ReportKind } from "./catalog";
import {
  drawApprovalsReport, drawCustomersReport, drawDeliveryReport, drawOrdersReport, drawProductsReport, drawRefundRequestsReport, drawSupportReport,
} from "./module-reports";
import type { ReportRange } from "./range";

/** The dates as the report states them. */
export const rangeLabel = (range: ReportRange) => span(range);

function opening(pdf: BrandedPdf, range: ReportRange, staff: Staff, now: Date) {
  pdf.meta([
    { label: "Dates", value: rangeLabel(range) },
    { label: "Compared with", value: span(range.previous) },
    { label: "Prepared by", value: staff.name },
    { label: "Generated", value: manilaTimestamp.format(now) },
  ]);
}

/** The Summary for the chosen dates, then the latest AI insights (their own stored window: 7 or 30 days). */
async function summaryReport(report: ReportKind, range: ReportRange, staff: Staff, now: Date, manager: boolean) {
  const pdf = await createBrandedPdf({ title: report.title, subtitle: [rangeLabel(range), "Philippine Time (UTC+8)"], now });
  const modules = await heldModules(DASHBOARD_DATA_MODULES);
  const targets = (await readServiceLevels(crmsDatabase))?.history ?? null;
  const figures = await loadDashboardFigures(ticketsDatabase, { period: range, modules, now, targets, unconfirmedHours: await currentUnconfirmedHours(), manager });
  drawDashboard(pdf, figures, { period: range, periodLabel: rangeLabel(range), now, preparedBy: staff.name });

  pdf.doc.addPage();
  pdf.heading("AI insights");
  if (!canSeeAiInsights(staff.role)) {
    pdf.line("Your Role does not open AI insights.", true);
    return pdf.finish();
  }
  // AI insights are worked out ahead for the last 7 or 30 days, not for any dates: the closer window is shown.
  const days = range.days <= PERIOD_DAYS[0] ? PERIOD_DAYS[0] : PERIOD_DAYS[1];
  const crms = crmsDatabase();
  const run = await loadLatestRun(crms, days);
  if (!run) {
    pdf.line("No AI insights yet.", true);
    return pdf.finish();
  }
  pdf.line(`AI insights are made for the last 7 or 30 days, not for any dates, so these cover the last ${run.days} days.`, true);
  const aiModules = await heldModules(AI_INSIGHTS_MODULES);
  const { dismissed } = await viewerState(crms, staff, run);
  drawInsights(pdf, run, visibleInsights(run.insights, aiModules, dismissed), visibleStats(run.stats, aiModules), now,
    { products: aiModules.includes(ORDERS_MODULE), ratings: aiModules.includes(FEEDBACK_MODULE) });
  return pdf.finish();
}

/** One report as PDF bytes. The caller has already checked the person holds the report's Module and is Manager-level. */
export async function buildReport(report: ReportKind, range: ReportRange, staff: Staff, now: Date): Promise<Buffer> {
  if (report.id === "summary") return summaryReport(report, range, staff, now, true);
  if (report.id === "transactions") {
    const window = { from: range.start, to: range.end };
    const loaded = await loadTransactions("all", { manager: true, now, range: window });
    if (!loaded.ok) throw new Error("The Orders could not be read");
    return transactionsPdf(loaded.ledger, { now, preparedBy: staff.name, toCollect: loaded.toCollect, refundsRead: loaded.refundsRead, range: window });
  }
  const pdf = await createBrandedPdf({ title: report.title, subtitle: [rangeLabel(range), "Philippine Time (UTC+8)"], now });
  opening(pdf, range, staff, now);
  switch (report.id) {
    case "customers": await drawCustomersReport(pdf, database(), range); break;
    case "orders": await drawOrdersReport(pdf, database(), range); break;
    case "products": await drawProductsReport(pdf, database(), range); break;
    case "delivery": await drawDeliveryReport(pdf, database(), range); break;
    case "refund-requests": await drawRefundRequestsReport(pdf, database(), range); break;
    case "support": await drawSupportReport(pdf, ticketsDatabase(), range); break;
    case "approvals": await drawApprovalsReport(pdf, crmsDatabase(), range); break;
  }
  return pdf.finish();
}
