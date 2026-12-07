import { fingerprintNewReturnPhotos, syncNotificationCopies } from "@/features/notifications/sync";
import { syncOrderEvents } from "@/features/notifications/order-events";
import { syncReturnEvents } from "@/features/notifications/return-events";
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { readCustomers, syncNewCustomers } from "@/features/notifications/notifications";
import { syncFeedbackEvents } from "@/features/notifications/feedback-events";
import { syncSlaMissedEvents, syncTicketEvents } from "@/features/notifications/ticket-events";
import { recordAudit } from "@/lib/audit-trail";
import { crmsDatabase } from "@/lib/crms-db";
import { database } from "@/lib/db";
import { gatewayAuditTrail } from "@/lib/gateway";
import { ORDERS_MODULE } from "@/lib/portal/config";
import { ticketsDatabase } from "@/lib/tickets-db";

export const dynamic = "force-dynamic";

/** True when a sync summary holds any positive count: the run created something worth a line in the log. */
function foundAnything(value: unknown): boolean {
  if (typeof value === "number") return value > 0;
  if (Array.isArray(value)) return value.length > 0;
  return !!value && typeof value === "object" && Object.values(value).some(foundAnything);
}

/** Counts only, so the metadata stays small (the service refuses more than 4 KB) and carries no Customer details. */
function counts(value: unknown): unknown {
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, counts(inner)]).filter(([, inner]) => inner !== undefined));
  return undefined;
}

/**
 * #841: a run that found something, or failed, is recorded under the scheduler; an empty run is not, so the log is not
 * filled with nothing-happened lines. What the run found (new Orders, Returns, Tickets) is recorded by its own events.
 */
async function auditSync(outcome: "success" | "failure", summary: Record<string, unknown>) {
  await recordAudit(gatewayAuditTrail, {
    module: ORDERS_MODULE, action: "storefront.sync_requested", outcome,
    actor: { type: "process", id: "notification-sync", display_name: "Notification sync" },
    target: { type: "system", id: "storefront", display_name: "Storefront" },
    description: outcome === "success" ? "The notification sync brought in new storefront activity." : "The notification sync failed.",
    occurred_at: new Date().toISOString(), metadata: summary, operationId: `notification-sync:${Date.now()}`,
  });
}

function authorised(header: string | null, secret: string): boolean {
  const given = Buffer.from(header ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);

  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/**
 * Finds Customers, Ticket, Order and Return events and low-rating Feedback CREOMS has not seen yet and creates their notifications.
 * Called by a scheduler, not by a browser, so it is outside the Portal session and
 * authenticated by a bearer secret instead.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CREOMS_SYNC_SECRET;

  if (!secret || !authorised(request.headers.get("authorization"), secret)) {
    return new NextResponse(null, { status: 401 });
  }

  try {
    const customers = await syncNewCustomers(crmsDatabase(), await readCustomers(database()));
    // The reply keeps the New Customer fields at the top level, as before.
    const tickets = await syncTicketEvents(crmsDatabase(), ticketsDatabase());

    // Feedback is isolated: its failure must not hide the syncs that already succeeded.
    const feedback = await syncFeedbackEvents(crmsDatabase(), ticketsDatabase()).catch((error) => {
      console.error("Feedback notification sync failed", error);

      return { error: "sync failed" };
    });

    const orders = await syncOrderEvents(crmsDatabase(), ticketsDatabase()).catch((error) => {
      console.error("Order notification sync failed", error);

      return { error: "sync failed" };
    });

    const slaMissed = await syncSlaMissedEvents(crmsDatabase(), ticketsDatabase()).catch((error) => {
      console.error("Service level notification sync failed", error);

      return { error: "sync failed" };
    });

    const returns = await syncReturnEvents(crmsDatabase(), database()).catch((error) => {
      console.error("Return notification sync failed", error);

      return { error: "sync failed" };
    });

    await fingerprintNewReturnPhotos(crmsDatabase(), database());
    await syncNotificationCopies();
    const summary = { ...customers, tickets, feedback, orders, slaMissed, returns };
    if (foundAnything(summary)) await auditSync("success", counts(summary) as Record<string, unknown>);
    return NextResponse.json(summary);
  } catch (error) {
    console.error("Notification sync failed", error);
    await auditSync("failure", { error: "sync failed" });

    return NextResponse.json({ error: "sync failed" }, { status: 500 });
  }
}
