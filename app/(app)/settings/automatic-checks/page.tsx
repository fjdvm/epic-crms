import { AutomaticChecksForm } from "@/features/management/automatic-checks-form";
import { SettingsSection } from "@/features/settings/settings-frame";
import { loadAutomaticChecks } from "@/features/settings/automatic-checks";
import { crmsDatabase } from "@/lib/crms-db";
import { requireManagement } from "@/lib/portal/staff";

export default async function AutomaticChecksSettingsPage() {
  await requireManagement();
  const checks = await loadAutomaticChecks(crmsDatabase()).catch(() => null);

  return (
    <SettingsSection title="Automatic checks" description="The limits that flag something for a person. Nothing is ever changed automatically.">
      <AutomaticChecksForm initial={checks} />
    </SettingsSection>
  );
}
