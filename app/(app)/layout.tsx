import { AppShell } from "@/components/layout/app-shell";
import { Copilot } from "@/features/ai-insights/advisor/copilot";
import { ALL_STAFF_TOPICS, BackgroundRefresh } from "@/features/orders/background-refresh";
import { loadNotifications, viewerFor } from "@/features/notifications/load";
import { crmsDatabase } from "@/lib/crms-db";
import { getShell } from "@/lib/portal/staff";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { staff, permittedPages } = await getShell();

  // Alerts name Customers, so only Staff with a Module that raises them see any, and each sees their own.
  const viewer = viewerFor(staff, permittedPages);
  const notifications = viewer ? await loadNotifications(crmsDatabase, viewer) : null;

  return (
    <AppShell staff={staff} permittedPages={permittedPages} notifications={notifications} hasBell={viewer !== null}
      copilot={<Copilot staff={staff} permittedPages={permittedPages} />}>
      {/* Every page stays live: a change in another tab or by a teammate refreshes it, so nothing done is offered again. */}
      <BackgroundRefresh topics={ALL_STAFF_TOPICS} />
      {children}
    </AppShell>
  );
}
