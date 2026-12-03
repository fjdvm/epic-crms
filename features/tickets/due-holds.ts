import { after } from "next/server";

import { nudgeStaff } from "@/features/notifications/staff-live";
import { ticketsWriterDatabase } from "@/lib/tickets-db";

import { returnDueHolds } from "./ticket-actions";

/**
 * Returns On hold Tickets whose time has come to Open before CREOMS reads or changes Tickets, so a hold never
 * outlasts its time while the storefront's scheduled job is late. Never fails the read: a refusal is logged and
 * the page shows what the database has. Other open pages hear about it on the Staff live feed.
 */
export async function returnDueHoldsBeforeRead(id?: number): Promise<void> {
  try {
    const returned = await returnDueHolds(ticketsWriterDatabase(), new Date(), id);
    if (returned.length === 0) return;

    after(async () => {
      try {
        await nudgeStaff();
      } catch (error) {
        console.error("Staff live feed could not hear about returned holds", error);
      }
    });
  } catch (error) {
    console.error("On hold Tickets could not be returned to Open", error);
  }
}
