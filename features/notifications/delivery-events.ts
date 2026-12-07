import type postgres from "postgres";

import { DEFAULT_SCHEMA, schemaIdent, type DeliveryFailedDetail, type DeliveryLateDetail, type SyncResult } from "./notifications";

type Ended = { booking_id: string; order_id: number; customer_id: string; customer_name: string; status: string };
type Late = { booking_id: string; order_id: number; customer_id: string; customer_name: string; late_reason: string };

const ENDED_STATUSES = new Set<string>(["EXPIRED", "CANCELED", "REJECTED"]);

/**
 * The team's Lalamove alerts read from the storefront (#920), each once per booking, for Fulfilment holders and every
 * Manager-level person with Orders, emailed through the Staff email foundation (category Delivery):
 * - `delivery-failed` when a booking ended before pickup: no rider found (EXPIRED), the rider cancelled (CANCELED) or the
 *   booking was rejected (REJECTED). The storefront moved the Order back to preparing and stamped `no_rider_at`. A failed
 *   drop-off is the same kind, from `syncFailedDeliveryEvents`.
 * - `delivery-late` when the storefront's late check marked the delivery late (`late_at`), once per delivery.
 * The ledgers make repeated and concurrent syncs idempotent; the first sync of ended bookings baselines (the no-rider
 * ledger from #898 carries over, so nothing alerts twice). Only CREOMS tables are written. Runs on the storefront's signal,
 * a reconnect or a person's action, never on a timer.
 */
export async function syncDeliveryEvents(writer: postgres.Sql, reader: postgres.Sql, schema: string = DEFAULT_SCHEMA): Promise<SyncResult> {
  // Before the storefront's migrations 0079 (no_rider_at) and 0087 (late_at) there is nothing to read.
  const columns = new Set((await reader<{ column_name: string }[]>`select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'order_lalamove_bookings' and column_name in ('no_rider_at', 'late_at')`).map((r) => r.column_name));
  const ended = columns.has("no_rider_at") ? (await reader<Ended[]>`
    select b.id as booking_id, b.order_id, o.customer_id, c.full_name as customer_name, b.status
    from public.order_lalamove_bookings b
    join public.orders o on o.id = b.order_id
    join public.customers c on c.id = o.customer_id
    where b.no_rider_at is not null`).filter((row) => ENDED_STATUSES.has(row.status)) : [];
  const late = columns.has("late_at") ? await reader<Late[]>`
    select b.id as booking_id, b.order_id, o.customer_id, c.full_name as customer_name, b.late_reason
    from public.order_lalamove_bookings b
    join public.orders o on o.id = b.order_id
    join public.customers c on c.id = o.customer_id
    where b.late_at is not null` : [];
  if (!columns.size) return { baselined: false, created: 0 };

  const s = schemaIdent(writer, schema);
  const result = await writer.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`${schema}.no-rider-sync`}))`;
    const [state] = await tx`select 1 from ${s}.no_rider_sync_state`;
    // A baseline marks existing ended bookings seen, so they never alert. Late marks are new with #920: none to baseline.
    const endedIds = new Set((await tx<{ booking_id: string }[]>`
      insert into ${s}.seen_no_rider (booking_id, emailed_at)
      select id, now() from unnest(${ended.map((e) => e.booking_id)}::text[]) as id
      on conflict do nothing
      returning booking_id`).map((row) => row.booking_id));
    const lateIds = new Set((await tx<{ booking_id: string }[]>`
      insert into ${s}.seen_delivery_late (booking_id)
      select id from unnest(${late.map((e) => e.booking_id)}::text[]) as id
      on conflict do nothing
      returning booking_id`).map((row) => row.booking_id));
    const baselined = state === undefined;
    if (baselined) await tx`insert into ${s}.no_rider_sync_state default values`;

    const alerts = [
      ...(baselined ? [] : ended.filter((e) => endedIds.has(e.booking_id)).map((e) => ({
        kind: "delivery-failed", customerId: e.customer_id, customerName: e.customer_name, orderId: e.order_id,
        detail: { status: e.status } as DeliveryFailedDetail,
      }))),
      ...late.filter((e) => lateIds.has(e.booking_id)).map((e) => ({
        kind: "delivery-late", customerId: e.customer_id, customerName: e.customer_name, orderId: e.order_id,
        detail: { late: e.late_reason === "past-eta" ? "past-eta" : "no-pickup" } as DeliveryLateDetail,
      })),
    ];
    for (const alert of alerts) {
      await tx`insert into ${s}.notifications (kind, customer_id, customer_name, order_id, detail)
        values (${alert.kind}, ${alert.customerId}, ${alert.customerName}, ${alert.orderId}, ${tx.json(alert.detail as never)})`;
    }
    return { baselined, created: alerts.length };
  });
  return result;
}
