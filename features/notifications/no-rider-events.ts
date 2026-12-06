import type postgres from "postgres";

import { sendAppEmail } from "@/lib/gateway";
import { appUrl as configuredAppUrl, FULFILMENT_MODULE } from "@/lib/portal/config";
import type { SendAppEmail } from "@/features/tickets/ticket-actions";

import { DEFAULT_SCHEMA, schemaIdent, type SyncResult } from "./notifications";
import { portalGateway } from "./portal-gateway";

export type NoRiderBooking = { bookingId: string; orderId: number };

/**
 * One alert per Lalamove booking that ended with no rider (owner's decision, 2026-12-06): the storefront moved its Order
 * back to preparing and stamped `no_rider_at`. Seen by everyone holding Fulfilment, who are also emailed once. The first
 * sync baselines; the lock and ledger make repeated and concurrent syncs idempotent. Only CREOMS tables are written.
 * Runs on the storefront's signal, a reconnect or a person's action, never on a timer.
 */
export async function syncNoRiderEvents(
  writer: postgres.Sql,
  reader: postgres.Sql,
  email: (bookings: NoRiderBooking[]) => Promise<void> = emailNoRider,
  schema: string = DEFAULT_SCHEMA,
): Promise<SyncResult> {
  // Before the storefront's migration 0079 there is nothing to read.
  const [{ present }] = await reader<{ present: boolean }[]>`select exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'order_lalamove_bookings' and column_name = 'no_rider_at') as present`;
  if (!present) return { baselined: false, created: 0 };

  const s = schemaIdent(writer, schema);
  const events = await reader<{ booking_id: string; order_id: number; customer_id: string; customer_name: string }[]>`
    select b.id as booking_id, b.order_id, o.customer_id, c.full_name as customer_name
    from public.order_lalamove_bookings b
    join public.orders o on o.id = b.order_id
    join public.customers c on c.id = o.customer_id
    where b.no_rider_at is not null`;

  const fresh = await writer.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`${schema}.no-rider-sync`}))`;
    const [state] = await tx`select 1 from ${s}.no_rider_sync_state`;
    const inserted = await tx<{ booking_id: string }[]>`
      insert into ${s}.seen_no_rider (booking_id)
      select * from unnest(${events.map(e => e.booking_id)}::text[])
      on conflict do nothing
      returning booking_id`;
    if (state === undefined) {
      await tx`insert into ${s}.no_rider_sync_state default values`;
      return null;
    }
    const ids = new Set(inserted.map(row => row.booking_id));
    const arrived = events.filter(event => ids.has(event.booking_id));
    if (arrived.length) {
      await tx`
        insert into ${s}.notifications (kind, customer_id, customer_name, order_id)
        select 'delivery-no-rider', * from unnest(
          ${arrived.map(e => e.customer_id)}::text[],
          ${arrived.map(e => e.customer_name)}::text[],
          ${arrived.map(e => e.order_id)}::integer[]
        )`;
    }
    return arrived;
  });

  if (fresh === null) return { baselined: true, created: 0 };
  if (fresh.length) await email(fresh.map(e => ({ bookingId: e.booking_id, orderId: e.order_id })));
  return { baselined: false, created: fresh.length };
}

type Person = { id: string; email?: string; role?: string; modules: string[] };

/** Emails everyone holding Fulfilment, whatever their Role (owner's decision, 2026-12-06), once per person per booking. */
export async function emailNoRider(
  bookings: NoRiderBooking[],
  { recipients = () => portalGateway().recipients(), send = sendAppEmail, appUrl = configuredAppUrl() }: {
    recipients?: () => Promise<Person[]>; send?: SendAppEmail; appUrl?: string;
  } = {},
): Promise<void> {
  let people: Person[];
  try {
    people = (await recipients()).filter(person => person.email && person.modules.includes(FULFILMENT_MODULE));
  } catch (error) {
    console.error("No-rider email recipients could not be read", error);
    return;
  }
  for (const { bookingId, orderId } of bookings) {
    for (const person of people) {
      try {
        await send({
          to: person.email!,
          title: `Order #${orderId}: no Lalamove rider`,
          body: `Lalamove found no rider for Order #${orderId}, so it is back in To ship. Book Lalamove again or dispatch it with a manual courier.`,
          button: { label: "Open the Delivery page", link: `${appUrl}/delivery/${orderId}` },
          idempotencyKey: `no-rider:${bookingId}:${person.id}`,
        });
      } catch (error) {
        console.error(`The no-rider email for Order #${orderId} could not be sent`, error);
      }
    }
  }
}
