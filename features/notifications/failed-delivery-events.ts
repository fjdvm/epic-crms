import type postgres from "postgres";

import { openTicket, type OpenTicketDeps } from "@/features/tickets/new-ticket";
import { gatewayAuditTrail, sendAppEmail, storefrontTicketUrl } from "@/lib/gateway";
import { recordAudit, type AuditTrail } from "@/lib/audit-trail";
import { appUrl as configuredAppUrl, FULFILMENT_MODULE, TICKETS_MODULE } from "@/lib/portal/config";
import { shopRole } from "@/lib/portal/roles";
import type { SendAppEmail } from "@/features/tickets/ticket-actions";

import { DEFAULT_SCHEMA, schemaIdent, type SyncResult } from "./notifications";
import { portalGateway } from "./portal-gateway";

/**
 * A delivery event the team hears about once (owner's decision, 2026-12-06):
 * - `failed`: Lalamove could not deliver after pickup (the storefront saved a `failed_deliveries` row with source lalamove);
 * - `fee-paid`: the Customer paid the redelivery fee, so the Order is ready to book again.
 */
export type DeliveryEvent = { id: string; kind: "failed" | "fee-paid"; orderId: number; customerId: string; customerName: string; reason: string };

export interface FailedDeliveryDeps {
  email?: (events: DeliveryEvent[]) => Promise<string[]>;
  /** Opens the Ticket of one failure and returns its id; null when it could not be opened (retried next sync). */
  ticket?: (event: DeliveryEvent) => Promise<number | null>;
}

const PROCESS = { type: "process" as const, id: "creoms", display_name: "CREOMS" };

/** The subject that names a failure's Ticket; also how a retry finds a Ticket it already opened. */
export const failedTicketSubject = (orderId: number) => `Delivery failed on Order #${orderId}: refund or deliver again`;

/**
 * Lalamove-reported failures and paid redelivery fees, each alerting once: an in-app notification for Fulfilment holders
 * and Managers with Orders, an email to Fulfilment holders and every Manager-level person, and, for a failure, one
 * unclaimed high-priority Ticket so the team helps the Customer choose a refund or a redelivery. The migration starts
 * the ledger, so nothing saved before CREOMS deploys is skipped. Runs on the storefront's signal, a reconnect or a
 * person's action, never on a timer. Only CREOMS tables are written here; the Ticket goes through the Tickets role.
 */
export async function syncFailedDeliveryEvents(
  writer: postgres.Sql,
  reader: postgres.Sql,
  { email = emailDeliveryEvents, ticket = openFailedDeliveryTicket(reader) }: FailedDeliveryDeps = {},
  schema: string = DEFAULT_SCHEMA,
): Promise<SyncResult> {
  // Before the storefront's migrations 0081 and 0082 (and the fee table's grant) there is nothing to read.
  const [{ failures, fees }] = await reader<{ failures: boolean; fees: boolean }[]>`select
    exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'failed_deliveries' and column_name = 'source') as failures,
    case when to_regclass('public.order_redelivery_fees') is null then false
      else has_table_privilege('public.order_redelivery_fees', 'select') end as fees`;
  if (!failures) return { baselined: false, created: 0 };

  const events: DeliveryEvent[] = [
    ...(await reader<{ id: string; order_id: number; customer_id: string; customer_name: string; reason: string }[]>`
      select f.id, f.order_id, o.customer_id, c.full_name as customer_name, f.reason
      from public.failed_deliveries f join public.orders o on o.id = f.order_id join public.customers c on c.id = o.customer_id
      where f.source = 'lalamove'`).map((r) => ({ id: r.id, kind: "failed" as const, orderId: r.order_id, customerId: r.customer_id, customerName: r.customer_name, reason: r.reason })),
    ...(fees ? (await reader<{ id: string; order_id: number; customer_id: string; customer_name: string }[]>`
      select r.id, r.order_id, o.customer_id, c.full_name as customer_name
      from public.order_redelivery_fees r join public.orders o on o.id = r.order_id join public.customers c on c.id = o.customer_id
      where r.status = 'paid'`).map((r) => ({ id: `fee:${r.id}`, kind: "fee-paid" as const, orderId: r.order_id, customerId: r.customer_id, customerName: r.customer_name, reason: "" })) : []),
  ];

  const s = schemaIdent(writer, schema);
  const created = await writer.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`${schema}.failed-delivery-sync`}))`;
    const [state] = await tx`select 1 from ${s}.failed_delivery_sync_state`;
    const inserted = await tx<{ event_id: string }[]>`
      insert into ${s}.seen_delivery_events (event_id, emailed_at, ticket_done_at)
      select id, ${state === undefined ? new Date() : null}::timestamptz, ${state === undefined ? new Date() : null}::timestamptz
      from unnest(${events.map((e) => e.id)}::text[]) as id
      on conflict do nothing
      returning event_id`;
    if (state === undefined) {
      await tx`insert into ${s}.failed_delivery_sync_state default values`;
      return null;
    }
    const ids = new Set(inserted.map((row) => row.event_id));
    const arrived = events.filter((event) => ids.has(event.id));
    if (arrived.length) {
      await tx`
        insert into ${s}.notifications (kind, customer_id, customer_name, order_id)
        select * from unnest(
          ${arrived.map((e) => (e.kind === "failed" ? "delivery-failed" : "delivery-fee-paid"))}::text[],
          ${arrived.map((e) => e.customerId)}::text[],
          ${arrived.map((e) => e.customerName)}::text[],
          ${arrived.map((e) => e.orderId)}::integer[]
        )`;
    }
    return arrived.length;
  });
  if (created === null) return { baselined: true, created: 0 };

  // Tickets and emails go after the commit and are retried on the next sync until done.
  const byId = new Map(events.map((e) => [e.id, e]));
  const pending = await writer<{ event_id: string; emailed_at: Date | null; ticket_done_at: Date | null }[]>`
    select event_id, emailed_at, ticket_done_at from ${s}.seen_delivery_events where emailed_at is null or ticket_done_at is null`;
  for (const row of pending) {
    const event = byId.get(row.event_id);
    if (!event || row.ticket_done_at) continue;
    if (event.kind !== "failed") {
      await writer`update ${s}.seen_delivery_events set ticket_done_at = now() where event_id = ${row.event_id}`;
      continue;
    }
    const id = await ticket(event).catch((error) => { console.error(`The failed-delivery Ticket for Order #${event.orderId} could not be opened`, error); return null; });
    if (id !== null) await writer`update ${s}.seen_delivery_events set ticket_done_at = now(), ticket_id = ${id} where event_id = ${row.event_id}`;
  }
  const due = pending.filter((row) => !row.emailed_at && byId.has(row.event_id)).map((row) => byId.get(row.event_id)!);
  if (due.length) {
    const sent = await email(due);
    if (sent.length) await writer`update ${s}.seen_delivery_events set emailed_at = now() where event_id = any(${sent}::text[]) and emailed_at is null`;
  }
  return { baselined: false, created };
}

/**
 * Opens the failure's Ticket unclaimed, as CREOMS, at high priority. A Ticket already open for it (same Order and subject)
 * is reused, so a retry after a lost ledger write never opens a second one.
 */
export function openFailedDeliveryTicket(
  reader: postgres.Sql,
  deps: { writer?: () => postgres.Sql; tickets?: () => postgres.Sql; audit?: AuditTrail; open?: OpenTicketDeps } = {},
) {
  return async (event: DeliveryEvent): Promise<number | null> => {
    const { ticketsDatabase, ticketsWriterDatabase } = await import("@/lib/tickets-db");
    const writer = deps.writer?.() ?? ticketsWriterDatabase();
    const tickets = deps.tickets?.() ?? ticketsDatabase();
    const subject = failedTicketSubject(event.orderId);
    const [existing] = await tickets<{ id: number }[]>`select id from tickets where order_id = ${event.orderId} and subject = ${subject} limit 1`;
    if (existing) return existing.id;
    const opened = await openTicket(writer, reader, null, {
      subject, customerId: event.customerId, orderId: event.orderId, priority: "high", category: "Delivery Issue",
      description: `Our rider couldn't deliver Order #${event.orderId} (${event.reason.toLowerCase()}). You can request a refund from your order page, or reply here if you'd like us to deliver it again. We'll send you a link to pay the new delivery fee first.`,
    }, deps.open ?? { storefrontTicketUrl, sendEmail: sendAppEmail });
    if (!opened.ok) {
      console.error(`The failed-delivery Ticket for Order #${event.orderId} was refused: ${opened.reason}`);
      return null;
    }
    await recordAudit(deps.audit ?? gatewayAuditTrail, {
      module: TICKETS_MODULE, action: "ticket.opened", outcome: "success", actor: PROCESS,
      target: { type: "ticket", id: String(opened.id), display_name: `TKT-${opened.id}` },
      description: `CREOMS opened TKT-${opened.id} because Lalamove could not deliver Order #${event.orderId}.`,
      metadata: { orderId: event.orderId, cause: "lalamove-failed-delivery", failedDeliveryId: event.id },
      occurred_at: new Date().toISOString(), operationId: JSON.stringify(["lalamove-failed-delivery", event.id]),
    });
    return opened.id;
  };
}

type Person = { id: string; email?: string; role?: string; modules: string[] };

/** Fulfilment holders and every Manager-level person (Manager, General Manager, CEO, VP, Admin), once each. */
export function deliveryTeam(people: Person[]): Person[] {
  return people.filter((person) => person.email && (person.modules.includes(FULFILMENT_MODULE) || shopRole(person.role ?? "") === "manager"));
}

/** Emails the team once per person per event. Returns the events whose every email was accepted; the rest retry. */
export async function emailDeliveryEvents(
  events: DeliveryEvent[],
  { recipients = () => portalGateway().recipients(), send = sendAppEmail, appUrl = configuredAppUrl() }: {
    recipients?: () => Promise<Person[]>; send?: SendAppEmail; appUrl?: string;
  } = {},
): Promise<string[]> {
  let people: Person[];
  try {
    people = deliveryTeam(await recipients());
  } catch (error) {
    console.error("Failed-delivery email recipients could not be read", error);
    return [];
  }
  const sent: string[] = [];
  for (const event of events) {
    const { orderId } = event;
    const message = event.kind === "failed"
      ? {
        title: `Order #${orderId}: Lalamove could not deliver it`,
        body: `Lalamove reported that the rider could not deliver Order #${orderId} to ${event.customerName} (${event.reason}). A Ticket was opened for the Customer, who can request a refund or ask for a redelivery. A Manager sends the redelivery fee from the Order's failed delivery page.`,
        button: { label: "Open the failed delivery", link: `${appUrl}/orders/${orderId}/failed-delivery` },
      }
      : {
        title: `Order #${orderId}: redelivery fee paid, ready to book`,
        body: `${event.customerName} paid the redelivery fee for Order #${orderId}. Check the goods and book Lalamove again from the Order's failed delivery page.`,
        button: { label: "Book the redelivery", link: `${appUrl}/orders/${orderId}/failed-delivery` },
      };
    let all = true;
    for (const person of people) {
      try {
        await send({ to: person.email!, ...message, idempotencyKey: `delivery-event:${event.id}:${person.id}` });
      } catch (error) {
        console.error(`The delivery email for Order #${orderId} could not be sent`, error);
        all = false;
      }
    }
    if (all) sent.push(event.id);
  }
  return sent;
}
