import { HolidaysCard } from "@/features/management/holidays-card";
import { WorkingHoursForm } from "@/features/management/working-hours-form";
import { ensureHolidays, loadHolidays, loadWorkingHours } from "@/features/management/working-hours";
import { SettingsSection } from "@/features/settings/settings-frame";
import { crmsDatabase } from "@/lib/crms-db";
import { requireManagement } from "@/lib/portal/staff";

export default async function WorkingHoursSettingsPage() {
  await requireManagement();
  const db = crmsDatabase();
  // The year's holidays are fetched the first time they are missing; a failure leaves the saved list.
  await ensureHolidays(db).catch((error) => console.error("Holidays could not be fetched", error));
  const [week, holidays] = await Promise.all([loadWorkingHours(db).catch(() => null), loadHolidays(db).catch(() => null)]);

  return (
    <SettingsSection title="Working hours" description="When the team answers Conversations, and the days the shop is closed. Outside them the AI replies.">
      <div className="grid grid-cols-2 gap-5">
        <WorkingHoursForm current={week} />
        <HolidaysCard holidays={holidays} />
      </div>
    </SettingsSection>
  );
}
