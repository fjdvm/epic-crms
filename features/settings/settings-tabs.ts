import { COMMERCE_SETTINGS_PAGE } from "@/lib/portal/pages";

/** Each person's own email switches (#924): the one Settings tab every Role opens. */
export const EMAIL_SETTINGS_PAGE = "/settings/email-notifications";

export interface SettingsTab {
  label: string;
  href: string;
  /** Shown under this heading in the Settings tab list. */
  group: "Shop" | "Your account";
  /** The shop's rules: Manager-level Roles holding Management only (Staff never hold it). */
  managers: boolean;
}

/** The Settings tab list, top to bottom: the shop's rules (Managers), then the person's own Email notifications. */
export const SETTINGS_TABS: readonly SettingsTab[] = [
  { label: "Orders", href: COMMERCE_SETTINGS_PAGE, group: "Shop", managers: true },
  { label: "Tickets", href: "/settings/tickets", group: "Shop", managers: true },
  { label: "Working hours", href: "/settings/working-hours", group: "Shop", managers: true },
  { label: "Automatic checks", href: "/settings/automatic-checks", group: "Shop", managers: true },
  { label: "Reports", href: "/settings/reports", group: "Shop", managers: true },
  { label: "Email notifications", href: EMAIL_SETTINGS_PAGE, group: "Your account", managers: false },
];

/** Whether these pages include the shop's rules: the shell lists them only for a Manager-level Role holding Management. */
export const opensShopSettings = (permittedPages: readonly string[]) => permittedPages.includes(COMMERCE_SETTINGS_PAGE);

/** The tabs this person may open. */
export function settingsTabsFor(permittedPages: readonly string[]): SettingsTab[] {
  const shop = opensShopSettings(permittedPages);
  return SETTINGS_TABS.filter((tab) => !tab.managers || shop);
}

/** Where Settings opens: the first shop tab for a Manager, otherwise Email notifications. */
export const settingsLanding = (permittedPages: readonly string[]) => settingsTabsFor(permittedPages)[0].href;
