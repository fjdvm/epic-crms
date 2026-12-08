import { auditDashboardExport } from "@/features/dashboard/export-audit";
import { reportById } from "@/features/reports/catalog";
import { buildReport } from "@/features/reports/build";
import { parseReportRange } from "@/features/reports/range";
import { pdfResponse } from "@/lib/export/pdf-template";
import { shopRole } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";

export const runtime = "nodejs";

const plain = (text: string, status: number) => new Response(text, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * A printable report from Settings › Reports for the From and To dates (both included, Philippine time). Reports are
 * Manager-level only (Staff have no Reports), and each needs its own Module; access is checked before anything is read.
 */
export async function GET(request: Request, context: RouteContext<"/api/reports/[report]">) {
  const report = reportById((await context.params).report);
  if (!report) return plain("No such report.", 404);
  const staff = await requireModule(report.module);
  if (shopRole(staff.role) !== "manager") return plain("Reports are for Managers.", 403);
  const params = new URL(request.url).searchParams;
  const now = new Date();
  const parsed = parseReportRange(params.get("from"), params.get("to"), now);
  if (!parsed.ok) return plain(parsed.reason, 400);
  // The Summary report carries on the Dashboard export's Audit Event (#752), with the dates as the choice.
  const audit = (result: Parameters<typeof auditDashboardExport>[3]) => report.id === "summary"
    ? auditDashboardExport(staff, "dashboard.pdf_exported", `${parsed.range.from}..${parsed.range.to}`, result, now) : Promise.resolve();
  let pdf: Buffer;
  try {
    pdf = await buildReport(report, parsed.range, staff, now);
  } catch (error) {
    console.error(`The ${report.label} report could not be made`, error);
    await audit({ outcome: "failure", reason: "unavailable" });
    return plain(`The ${report.label} report could not be made.`, 500);
  }
  await audit({ outcome: "success" });
  return pdfResponse(pdf, `${report.id}-${parsed.range.from}-to-${parsed.range.to}.pdf`);
}
