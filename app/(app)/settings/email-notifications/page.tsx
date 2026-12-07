import { emailHolder, loadMutedCategories, shownCategories } from "@/features/notifications/email-preferences";
import { EmailPreferencesForm } from "@/features/notifications/email-preferences-form";
import { SettingsSection } from "@/features/settings/settings-frame";
import { crmsDatabase } from "@/lib/crms-db";
import { getShell } from "@/lib/portal/staff";

/** Each person's own email switches (#924), for every Role. Only the categories whose Module they hold. */
export default async function EmailNotificationsPage() {
  const { staff, permittedPages } = await getShell();
  const shown = shownCategories(emailHolder(staff.role, permittedPages));
  const muted = await loadMutedCategories(crmsDatabase(), staff.id).catch((error) => {
    console.error("Email preferences could not be read", error);
    return null;
  });

  return (
    <SettingsSection
      title="Email notifications"
      description="Get an email copy of your CREOMS alerts, sent at once. Each email gives the number, the Customer's name, a short reason and an Open in CREOMS button."
    >
      <div className="max-w-[48rem]">
        {muted === null
          ? <p role="status" className="text-sm text-[#8a5a00]">Your email settings could not be loaded. Reload the page to change them.</p>
          : <EmailPreferencesForm shown={shown} muted={muted} />}
      </div>
    </SettingsSection>
  );
}
