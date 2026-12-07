import type postgres from "postgres";

import { DEFAULT_SCHEMA, schemaIdent, type ConflictDetail, type NotificationKind, type SyncResult } from "./notifications";

type ConflictKind = Extract<NotificationKind, "payment-conflict" | "refund-failed" | "courier-conflict">;

export interface ConflictEvent {
  /** One per occurrence: a flagged invoice, a refund's failed try, or a Lalamove status on the Order's latest booking. */
  key: string;
  kind: ConflictKind;
  orderId: number;
  customerId: string;
  customerName: string;
  detail: ConflictDetail;
}

/**
 * Money or courier states that disagree with ours (#922), read from the storefront. Each is listed while it lasts, keyed by
 * occurrence, so the ledger alerts it once and a resolved one simply stops being listed:
 * - Xendit money the storefront flagged for a Manager (`needs_manager_review`): paid after the Order was cancelled, or for
 *   a different amount;
 * - a refund Xendit refused or failed, once per try (a Retry bumps `retry_count`, so a second failure alerts again);
 * - the Order's latest Lalamove booking Completed while the Order is not delivered, or ended (cancelled, rejected, expired)
 *   while the Order still shows dispatched by Lalamove with no no-rider release and no open failed delivery.
 * A table the storefront has not granted yet reads as nothing.
 */
export async function readConflictEvents(reader: postgres.Sql): Promise<ConflictEvent[]> {
  const [present] = await reader<{ invoices: boolean; refunds: boolean; bookings: boolean; failures: boolean }[]>`select
    to_regclass('public.order_xendit_invoices') is not null as invoices,
    to_regclass('public.order_refunds') is not null as refunds,
    to_regclass('public.order_lalamove_bookings') is not null as bookings,
    to_regclass('public.failed_deliveries') is not null as failures`;
  type Row = { key: string; order_id: number; customer_id: string; customer_name: string; reason: string };
  const events: ConflictEvent[] = [];
  const add = (kind: ConflictKind, rows: Row[]) => events.push(...rows.map((r) => ({
    key: r.key, kind, orderId: r.order_id, customerId: r.customer_id, customerName: r.customer_name,
    detail: { reason: r.reason as ConflictDetail["reason"] },
  })));

  if (present.invoices) add("payment-conflict", await reader<Row[]>`
    select 'payment-conflict:' || i.id as key, o.id as order_id, o.customer_id, c.full_name as customer_name,
      case when o.status = 'cancelled' then 'cancelled' else 'amount' end as reason
    from public.order_xendit_invoices i join public.orders o on o.id = i.order_id join public.customers c on c.id = o.customer_id
    where i.needs_manager_review and i.status in ('PAID', 'SETTLED')`);

  if (present.refunds) add("refund-failed", await reader<Row[]>`
    select 'refund-failed:' || r.id || ':' || r.retry_count as key, r.order_id, r.customer_id, c.full_name as customer_name,
      r.source as reason
    from public.order_refunds r join public.customers c on c.id = r.customer_id
    where r.status = 'failed'`);

  if (present.bookings) add("courier-conflict", await reader<Row[]>`
    select 'courier-conflict:' || b.id || ':' || (case when b.status = 'COMPLETED' then 'completed' else 'ended' end) as key,
      o.id as order_id, o.customer_id, c.full_name as customer_name,
      case when b.status = 'COMPLETED' then 'completed' else 'cancelled' end as reason
    from public.order_lalamove_bookings b join public.orders o on o.id = b.order_id join public.customers c on c.id = o.customer_id
    where b.id = (select l.id from public.order_lalamove_bookings l where l.order_id = b.order_id order by l.created_at desc, l.id desc limit 1)
      and (
        (b.status = 'COMPLETED' and o.status not in ('delivered', 'received'))
        or (b.status in ('CANCELED', 'REJECTED', 'EXPIRED') and o.status = 'dispatched' and o.courier = 'Lalamove'
          and to_jsonb(b)->>'no_rider_at' is null
          ${present.failures ? reader`and not exists (select 1 from public.failed_deliveries f where f.order_id = o.id and f.rebooked_at is null)` : reader``})
      )`);

  return events;
}

/**
 * Raises one in-app alert per conflict, for Manager-level Roles holding Payments (money) or Fulfilment (courier); the
 * email copies follow under "Conflicts & money". The very first run only marks the conflicts already there as seen, so a
 * deploy never alerts old ones. Runs on the storefront's signal, a reconnect or a person's action, never on a timer.
 */
export async function syncConflictEvents(
  writer: postgres.Sql,
  reader: postgres.Sql,
  schema: string = DEFAULT_SCHEMA,
): Promise<SyncResult> {
  const s = schemaIdent(writer, schema);
  const events = await readConflictEvents(reader);

  return writer.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`${schema}.conflict-sync`}))`;
    const [state] = await tx`select 1 from ${s}.conflict_sync_state`;
    const fresh = new Set((await tx<{ event_key: string }[]>`
      insert into ${s}.seen_conflict_events (event_key)
      select * from unnest(${events.map((e) => e.key)}::text[])
      on conflict do nothing
      returning event_key`).map((r) => r.event_key));
    if (!state) {
      await tx`insert into ${s}.conflict_sync_state default values`;
      return { baselined: true, created: 0 };
    }
    let created = 0;
    for (const e of events.filter((event) => fresh.has(event.key))) {
      await tx`insert into ${s}.notifications (kind, customer_id, customer_name, order_id, detail)
        values (${e.kind}, ${e.customerId}, ${e.customerName}, ${e.orderId}, ${tx.json({ reason: e.detail.reason })})`;
      created++;
    }
    return { baselined: false, created };
  });
}
