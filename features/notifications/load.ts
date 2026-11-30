import type postgres from "postgres";

import { SENIOR_PWD_PAGE } from "@/lib/portal/pages";
import { shopRole } from "@/lib/portal/roles";
import { DEFAULT_SCHEMA, listNotifications, type NotificationFeed, type Viewer } from "./notifications";

/** The bell's feed; a missing or unreachable database becomes `null` so the header still renders. */
export async function loadNotifications(
  connect: () => postgres.Sql,
  viewer: Viewer,
): Promise<NotificationFeed | null> {
  try {
    return await listNotifications(connect(), DEFAULT_SCHEMA, undefined, viewer);
  } catch (error) {
    console.error("Notifications could not be read", error);

    return null;
  }
}

/** Who is looking at the bell, from the pages the Portal lets them open; null when it shows them nothing. */
export function viewerFor(staff: { username: string; role?: string }, permittedPages: string[]): Viewer | null {
  const viewer = {
    customerProfiles: permittedPages.includes("/customer-profiles"),
    ticketsStaffId: permittedPages.includes("/tickets") ? staff.username : null,
    feedback: permittedPages.includes("/feedback"),
    orders: permittedPages.includes("/orders"),
    payments: permittedPages.includes("/transactions"),
    returns: permittedPages.includes("/returns"),
    seniorPwd: permittedPages.includes(SENIOR_PWD_PAGE),
    manager: shopRole(staff.role ?? "") === "manager",
  };

  return viewer.customerProfiles || viewer.ticketsStaffId !== null || viewer.feedback || viewer.orders || viewer.payments || viewer.returns || viewer.seniorPwd ? viewer : null;
}
