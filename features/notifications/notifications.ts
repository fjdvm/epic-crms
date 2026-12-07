import type postgres from "postgres";

import { FULFILMENT_MODULE, ORDERS_MODULE, PAYMENTS_MODULE, RETURNS_MODULE } from "@/lib/portal/config";

export const DEFAULT_SCHEMA = "crms";

export interface NewCustomer {
  id: string;
  name: string;
}

export type NotificationKind = "new-customer" | "ticket-new" | "ticket-message" | "ticket-not-fixed" | "ticket-reassigned" | "ticket-escalated" | "ticket-sent-back" | "feedback-low" | "order-delivery-fee" | "order-placed" | "order-free-delivery" | "order-payment-proof" | "order-overdue" | "payment-review" | "payment-review-overdue" | "return-requested" | "delivery-no-rider" | "delivery-failed" | "delivery-late" | "ticket-sla-missed" | "payment-conflict" | "refund-failed" | "courier-conflict" | "unusual-activity";

/** What a Reassign alert says. `side` is whether the reader was the previous or the new Claimer. */
export interface ReassignDetail {
  side: "previous" | "new";
  from: string;
  to: string;
  by: string;
  reason: string;
  /** How many Tickets moved at once; 1 names the Ticket by `ticketId`. */
  count: number;
}

/** What an escalation alert says: why, the Claimer's note and who asked. */
export interface EscalationDetail {
  reason: string;
  note: string;
  by: string;
}

/** What a "sent back" alert says: which Manager and their note. */
export interface SentBackDetail {
  by: string;
  note: string;
}

/** Which Service level target a Ticket missed. */
export interface SlaMissedDetail {
  target: "first_reply" | "resolve";
}

/**
 * Why a Lalamove booking failed before pickup (#920): no rider found (EXPIRED), the rider cancelled (CANCELED) or Lalamove
 * rejected it (REJECTED). A `delivery-failed` alert without it is a failed drop-off.
 */
export interface DeliveryFailedDetail {
  status: "EXPIRED" | "CANCELED" | "REJECTED";
}

/** Why a Lalamove delivery is late (#920): no rider or pickup in time, or past the estimated arrival. */
export interface DeliveryLateDetail {
  late: "no-pickup" | "past-eta";
}

/**
 * What a conflict alert (#922) is about, never an amount: money paid after the Order was cancelled or for a different
 * amount; which refund failed (a cancellation, one after dispatch, or a Return); or Lalamove Completed or cancelled.
 */
export interface ConflictDetail {
  reason: "cancelled" | "amount" | "cancellation" | "dispatched-cancellation" | "return" | "completed";
}

/**
 * An Unusual activity alert (#921): the card's key and Module, the fixed rule with its numbers, the list it leads to
 * and the Return or Order numbers it names. Never AI text.
 */
export interface UnusualActivityDetail {
  card: string;
  module: string;
  summary: string;
  href: string;
  items: string[];
}

export type NotificationDetail = ReassignDetail | EscalationDetail | SentBackDetail | SlaMissedDetail | DeliveryFailedDetail | DeliveryLateDetail | ConflictDetail | UnusualActivityDetail;

export interface Notification {
  id: string;
  kind: NotificationKind;
  customerId: string;
  customerName: string;
  /** The Ticket a Ticket notification is about; null for a New Customer. */
  ticketId: number | null;
  /** The Order a Feedback or Order notification is about. Rating is only for Feedback. */
  orderId: number | null;
  rating: number | null;
  /** The Return whose request raised this alert; null for other kinds. */
  returnId: number | null;
  /** Who moved what and why (reassigned), or the escalation note (escalated, sent back); null for other kinds. */
  detail?: NotificationDetail | null;
  /** When CREOMS first saw the event, such as the person becoming a Customer. */
  createdAt: Date;
  read: boolean;
}

/**
 * Whose bell is being read. New Customer alerts go to Staff with the Customer Profiles Module.
 * Ticket alerts go to Staff with the Tickets Module (`ticketsStaffId` is their Portal id, null
 * without the Module): to everyone when addressed to no one, otherwise to the Claimer alone.
 * Feedback alerts require Feedback; Order alerts require Orders or Payments; Return alerts require Returns.
 */
export interface Viewer {
  customerProfiles: boolean;
  ticketsStaffId: string | null;
  feedback: boolean;
  orders: boolean;
  payments: boolean;
  returns: boolean;
  /** The Fulfilment Module: alerts for Lalamove bookings that ended with no rider, and failed deliveries. */
  fulfilment?: boolean;
  /** A Manager: alerts for Orders left unconfirmed past the limit go to Managers with the Orders Module only. */
  manager?: boolean;
}

const NEW_CUSTOMER_VIEWER: Viewer = { customerProfiles: true, ticketsStaffId: null, feedback: false, orders: false, payments: false, returns: false };

/** The rows of `crms.notifications` this viewer may see and mark read. */
export function visibleTo(sql: postgres.Sql | postgres.TransactionSql, viewer: Viewer) {
  return sql`(
    (kind = 'new-customer' and ${viewer.customerProfiles})
    or (kind = 'feedback-low' and ${viewer.feedback})
    or (kind in ('order-delivery-fee', 'order-placed', 'order-free-delivery') and ${viewer.orders})
    or (kind = 'order-payment-proof' and ${viewer.payments})
    or (kind = 'order-overdue' and ${viewer.orders && viewer.manager === true})
    or (kind in ('payment-review', 'payment-review-overdue') and ${viewer.payments && viewer.manager === true})
    or (kind = 'return-requested' and ${viewer.returns})
    or (kind = 'delivery-no-rider' and ${viewer.fulfilment === true})
    or (kind in ('delivery-failed', 'delivery-late') and ${viewer.fulfilment === true || (viewer.orders && viewer.manager === true)})
    or (kind in ('payment-conflict', 'refund-failed') and ${viewer.payments && viewer.manager === true})
    or (kind = 'courier-conflict' and ${viewer.fulfilment === true && viewer.manager === true})
    or (kind = 'unusual-activity' and (
      (detail->>'module' = ${RETURNS_MODULE} and ${viewer.returns})
      or (detail->>'module' = ${FULFILMENT_MODULE} and ${viewer.fulfilment === true})
      or (detail->>'module' = ${ORDERS_MODULE} and ${viewer.orders && viewer.manager === true})
      or (detail->>'module' = ${PAYMENTS_MODULE} and ${viewer.payments && viewer.manager === true})))
    or (kind = 'ticket-sla-missed' and ${viewer.ticketsStaffId !== null && viewer.manager === true})
    or (kind in ('ticket-new', 'ticket-message', 'ticket-not-fixed', 'ticket-reassigned', 'ticket-escalated', 'ticket-sent-back') and ${viewer.ticketsStaffId !== null}
      and (recipient_id is null or recipient_id = ${viewer.ticketsStaffId}))
  )`;
}

export interface NotificationFeed {
  unread: number;
  notifications: Notification[];
}

export interface SyncResult {
  /** True on the very first run, which only marks existing Customers as seen. */
  baselined: boolean;
  created: number;
}

/** The schema name goes into SQL text, so it must be a plain identifier. */
export function schemaIdent(sql: postgres.Sql, schema: string) {
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error(`Invalid schema name: ${schema}`);

  return sql(schema);
}

/**
 * Creates one notification for each Customer CREOMS has not seen before. Idempotent and safe to
 * run concurrently: runs serialise on an advisory lock, and the unique customer_id is the
 * backstop. The very first run marks everyone as seen without creating notifications.
 *
 * `customers` is every verified Customer, read from the storefront by the read-only role.
 */
export async function syncNewCustomers(
  writer: postgres.Sql,
  customers: NewCustomer[],
  schema: string = DEFAULT_SCHEMA,
): Promise<SyncResult> {
  const s = schemaIdent(writer, schema);
  const ids = customers.map((c) => c.id);

  return writer.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`${schema}.sync`}))`;

    const [state] = await tx`select 1 from ${s}.sync_state`;
    const baselined = state === undefined;

    const fresh = await tx<{ customer_id: string }[]>`
      insert into ${s}.seen_customers (customer_id)
      select * from unnest(${ids}::text[])
      on conflict do nothing
      returning customer_id`;

    if (baselined) {
      await tx`insert into ${s}.sync_state default values`;

      return { baselined: true, created: 0 };
    }

    if (fresh.length === 0) return { baselined: false, created: 0 };

    const nameById = new Map(customers.map((c) => [c.id, c.name]));
    const freshIds = fresh.map((f) => f.customer_id);
    const freshNames = freshIds.map((id) => nameById.get(id) ?? "");

    const created = await tx`
      insert into ${s}.notifications (customer_id, customer_name)
      select * from unnest(${freshIds}::text[], ${freshNames}::text[])
      on conflict (customer_id) where kind = 'new-customer' do nothing
      returning id`;

    return { baselined: false, created: created.length };
  });
}

/** Unread count and the most recent notifications the viewer may see, newest first. Read state is shared. */
export async function listNotifications(
  writer: postgres.Sql,
  schema: string = DEFAULT_SCHEMA,
  limit = 20,
  viewer: Viewer = NEW_CUSTOMER_VIEWER,
): Promise<NotificationFeed> {
  const s = schemaIdent(writer, schema);

  const [{ unread }] = await writer<{ unread: number }[]>`
    select count(*)::int as unread from ${s}.notifications
    where read_at is null and ${visibleTo(writer, viewer)}`;

  const rows = await writer<
    {
      id: string;
      kind: NotificationKind;
      customer_id: string;
      customer_name: string;
      ticket_id: number | null;
      order_id: number | null;
      rating: number | null;
      return_id: number | null;
      detail: NotificationDetail | null;
      created_at: Date;
      read_at: Date | null;
    }[]
  >`
    select id::text, kind, customer_id, customer_name, ticket_id, order_id, rating, return_id, detail, created_at, read_at
    from ${s}.notifications
    where ${visibleTo(writer, viewer)}
    order by created_at desc, id desc
    limit ${limit}`;

  return {
    unread,
    notifications: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      customerId: r.customer_id,
      customerName: r.customer_name,
      ticketId: r.ticket_id,
      orderId: r.order_id,
      rating: r.rating,
      returnId: r.return_id,
      detail: r.detail,
      createdAt: r.created_at,
      read: r.read_at !== null,
    })),
  };
}

export async function markRead(
  writer: postgres.Sql,
  id: string,
  schema: string = DEFAULT_SCHEMA,
  viewer: Viewer = NEW_CUSTOMER_VIEWER,
): Promise<void> {
  if (!/^\d+$/.test(id)) return;

  const s = schemaIdent(writer, schema);

  await writer`
    update ${s}.notifications set read_at = now()
    where id = ${id}::bigint and read_at is null and ${visibleTo(writer, viewer)}`;
}

/** Marks read only what the viewer can see, so one Module's Staff never clear another's alerts. */
export async function markAllRead(
  writer: postgres.Sql,
  schema: string = DEFAULT_SCHEMA,
  viewer: Viewer = NEW_CUSTOMER_VIEWER,
): Promise<void> {
  const s = schemaIdent(writer, schema);

  await writer`
    update ${s}.notifications set read_at = now()
    where read_at is null and ${visibleTo(writer, viewer)}`;
}

/** Every verified Customer in the storefront, via the read-only role. Leads are excluded. */
export async function readCustomers(reader: postgres.Sql): Promise<NewCustomer[]> {
  return reader<NewCustomer[]>`
    select c.id, c.full_name as name
    from public.customers c
    join neon_auth."user" u on u.id::text = c.id and u."emailVerified"`;
}
