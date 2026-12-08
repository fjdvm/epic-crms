import { REPORTS } from "@/features/reports/catalog";
import { manilaToday, shiftDate } from "@/features/reports/range";
import { ReportsPanel } from "@/features/reports/reports-panel";
import { SettingsSection } from "@/features/settings/settings-frame";
import { heldModules, requireManagement } from "@/lib/portal/staff";

/** Printable reports for chosen dates (owner's request, 2026-12-08). Manager-level Roles holding Management; each report needs its Module. */
export default async function ReportsSettingsPage() {
  await requireManagement();
  const held = await heldModules(REPORTS.map((report) => report.module));
  const today = manilaToday(new Date());

  return (
    <SettingsSection title="Reports" description="Printable reports for the dates you pick. Each one downloads as its own PDF.">
      <ReportsPanel reports={REPORTS.filter((report) => held.includes(report.module))} today={today} defaultFrom={shiftDate(today, -6)} />
    </SettingsSection>
  );
}
