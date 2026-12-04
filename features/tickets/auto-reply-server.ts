
import { crmsDatabase } from "@/lib/crms-db";
import { gatewayAuditTrail } from "@/lib/gateway";
import { requestAutoReply } from "@/lib/storefront";
import { ticketsDatabase } from "@/lib/tickets-db";
import { loadWorkingHours, observedHolidays } from "@/features/management/working-hours";

import { runAutoReplies, type SweepResult } from "./auto-reply-run";
import { wakeAt } from "./auto-reply-wake";

/**
 * One sweep with the real databases and storefront. Never throws: a failed sweep is logged and the next one retries.
 * When a Message is left to Staff during working hours, one more sweep is set for when it is due.
 */
export async function sweepAutoReplies(): Promise<SweepResult | null> {
  try {
    const crms = crmsDatabase();
    const result = await runAutoReplies({
      crms,
      storefront: ticketsDatabase(),
      week: () => loadWorkingHours(crms),
      holidays: () => observedHolidays(crms),
      ask: requestAutoReply,
      audit: gatewayAuditTrail,
    });
    wakeAt(result.nextDueAt, sweepAutoReplies);
    return result;
  } catch (error) {
    console.error("The AI auto-reply sweep failed", error);
    return null;
  }
}
