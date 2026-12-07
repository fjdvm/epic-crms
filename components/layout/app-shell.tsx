"use client";

import React from "react";
import { useMounted } from "@/hooks/use-mounted";
import { usePathname } from "next/navigation";
import { useTrackInAppHistory } from "@/lib/navigation/in-app-history";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { Sidebar } from "./sidebar";
import { Header } from "./header";
import { RateLimitBanner } from "@/components/rate-limit/rate-limit-banner";
import { HeaderSlotProvider } from "./header-slot";
import { StaffProvider } from "./staff-context";
import type { Staff } from "@/lib/portal/client";
import {
  markAllNotificationsRead,
  refreshAllPages,
  markNotificationRead,
  pollNotifications,
  staffNotificationsLiveUrl,
} from "@/features/notifications/actions";
import { LiveUpdatesProvider } from "@/features/notifications/live-updates";
import type { NotificationFeed } from "@/features/notifications/notifications";

function MainContent({ children }: { children: React.ReactNode }) {
  const { open } = useSidebar();
  const pathname = usePathname();
  const mounted = useMounted();
  useTrackInAppHistory();

  // Use a stable class during SSR/hydration (ml-[--sidebar-width], matching defaultOpen=true).
  // After mount, switch to the dynamic value based on sidebar state.
  const marginClass = !mounted || open ? "md:ml-(--sidebar-width)" : "md:ml-0";

  return (
    <HeaderSlotProvider>
    <div
      className={`flex-1 flex flex-col min-w-0 transition-[margin] duration-300 ${marginClass}`}
    >
      <Header />
      <RateLimitBanner />

      <main
        key={pathname}
        className="flex-1 w-full bg-background relative overflow-y-auto overflow-x-hidden"
      >
        {children}
      </main>
    </div>
    </HeaderSlotProvider>
  );
}

/**
 * The Copilot stays mounted everywhere so its chat survives navigation, but is hidden on Conversations,
 * where its floating button would sit over the reply field's Send button.
 */
export function CopilotSlot({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const hidden = pathname === "/conversations" || pathname.startsWith("/conversations/");
  return <div hidden={hidden} data-copilot-slot>{children}</div>;
}

export function AppShell({
  staff,
  permittedPages,
  notifications = null,
  hasBell = false,
  copilot = null,
  children,
}: {
  staff: Staff;
  permittedPages: string[];
  notifications?: NotificationFeed | null;
  /** Whether any alert can reach this Staff member; without one the bell neither polls nor listens. */
  hasBell?: boolean;
  /** The floating Copilot, kept outside the page so its chat survives navigation. */
  copilot?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <StaffProvider staff={staff} permittedPages={permittedPages}>
      <LiveUpdatesProvider
        initialFeed={notifications}
        poll={pollNotifications}
        enabled={hasBell}
        liveUrl={staffNotificationsLiveUrl}
        markRead={markNotificationRead}
        markAllRead={markAllNotificationsRead}
        refreshAll={refreshAllPages}
      >
        <SidebarProvider defaultOpen={true}>
          <div className="flex min-h-screen w-full bg-background text-foreground relative">
            <Sidebar />
            <MainContent>{children}</MainContent>
            {copilot && <CopilotSlot>{copilot}</CopilotSlot>}
          </div>
        </SidebarProvider>
      </LiveUpdatesProvider>
    </StaffProvider>
  );
}
