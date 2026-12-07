import { redirect } from "next/navigation";

import { settingsLanding } from "@/features/settings/settings-tabs";
import { getShell } from "@/lib/portal/staff";

/** /settings opens the first tab this person may see: Orders for a Manager, Email notifications for everyone else. */
export default async function SettingsPage() {
  const { permittedPages } = await getShell();
  redirect(settingsLanding(permittedPages));
}
