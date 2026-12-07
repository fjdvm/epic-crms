import { SettingsFrame } from "@/features/settings/settings-frame";

/** Settings: one tab list for everyone. Each tab's page checks its own access on the server. */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return <SettingsFrame>{children}</SettingsFrame>;
}
