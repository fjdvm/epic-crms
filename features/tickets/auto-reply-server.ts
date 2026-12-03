import "server-only";

import { crmsDatabase } from "@/lib/crms-db";
import { gatewayAuditTrail } from "@/lib/gateway";
import { requestAutoReply } from "@/lib/storefront";
import { ticketsDatabase } from "@/lib/tickets-db";
import { loadWorkingHours, observedHolidays } from "@/features/management/working-hours";

import { runAutoReplies } from "./auto-reply-run";

/** One sweep with the real databases and storefront. Never throws: a failed sweep is logged and the next one retries. */
export async function sweepAutoReplies(): Promise<{ asked: number; replied: number } | null> {
  try {
    const crms = crmsDatabase();
    return await runAutoReplies({
      crms,
      storefront: ticketsDatabase(),
      week: () => loadWorkingHours(crms),
      holidays: () => observedHolidays(crms),
      ask: requestAutoReply,
      audit: gatewayAuditTrail,
    });
  } catch (error) {
    console.error("The AI auto-reply sweep failed", error);
    return null;
  }
}
