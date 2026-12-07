import { crmsDatabase } from "@/lib/crms-db";
import { getShell } from "@/lib/portal/staff";
import { EmailPreferencesForm } from "@/features/notifications/email-preferences-form";
import { EmailPreferencesFrame } from "@/features/notifications/email-preferences-frame";
import { emailHolder, loadMutedCategories, shownCategories } from "@/features/notifications/email-preferences";

/** Each person's own email switches (#924), opened from the user menu. Only the categories whose Module they hold. */
export default async function EmailNotificationsPage() {
  const { staff, permittedPages } = await getShell();
  const shown = shownCategories(emailHolder(staff.role, permittedPages));
  const muted = await loadMutedCategories(crmsDatabase(), staff.id).catch((error) => {
    console.error("Email preferences could not be read", error);
    return null;
  });

  return (
    <EmailPreferencesFrame>
      {muted === null
        ? <p role="status" className="text-sm text-[#8a5a00]">Your email settings could not be loaded. Reload the page to change them.</p>
        : <EmailPreferencesForm shown={shown} muted={muted} />}
    </EmailPreferencesFrame>
  );
}
