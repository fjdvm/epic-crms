import { customerNameSql } from "@/lib/deleted-customer";
import type postgres from "postgres";

import type { RefundAccount } from "@/features/returns/refund-account-view";

import { getOrderById, type CustomerOrder } from "@/features/customer-profiles/orders";
import { paymentStatusOf } from "@/features/customer-profiles/rules";
import { safeReason } from "./placement-audit";
import { isOccurrence, isStatusEmailKind, type FailedEmail, type StatusEmailKind } from "./status-emails";
import { freeDeliveryRule, type FreeDeliveryRule } from "./free-delivery";
import { ORDER_PHASES, PHASE_SQL, RETURN_STATE_SQL, type OrderPhase, type ReturnState } from "./order-phase";
import { isHiddenPayment, shownOrdersSql } from "./payment-methods";
import { lalamoveLiveSql } from "./lalamove-live";

export const ORDERS_PAGE_SIZE = 25;

/** The storefront's Order statuses, in the order an Order moves through them. */
export const ORDER_STATUSES = [
  "placed",
  "confirmed",
  "awaiting payment",
  "paid",
  "preparing",
  "dispatched",
  "delivered",
  "received",
  "cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Staff may cancel an Order up to `preparing`; nobody can cancel a `dispatched` Order. */
export const CANCELLABLE_STATUSES: readonly string[] = ["placed", "confirmed", "awaiting payment", "paid", "preparing"];

/**
 * The Orders page's tabs are the Order phases (owner's decision, 2026-12-06), then Returns and All. "returns" is a
 * filter, not a phase: the Orders with a Return not cancelled, whatever their phase. "cancel-requests" is a filter
 * reached from the Dashboard and the Cancel requests link: Orders whose Customer asked to cancel and wait for a person.
 */
export type OrderTab = OrderPhase | "returns" | "all" | "cancel-requests";

/** The tabs shown, in order. */
export const ORDER_TABS: OrderTab[] = [...ORDER_PHASES.map(({ key }) => key), "returns", "all"];

/** Every tab a link may open, the Cancel requests filter included. */
export const LIST_FILTERS: OrderTab[] = [...ORDER_TABS, "cancel-requests"];

export type PaymentLabel = ReturnType<typeof paymentStatusOf>;

export interface OrderQuery {
  tab?: OrderTab;
  page?: number;
  pageSize?: number;
}

export interface OrderRow {
  /**
   * Only on the screen, never from the server: a move Staff just confirmed is still being saved. Set by the optimistic
   * update, so it clears by itself when the server answers or refuses.
   */
  saving?: boolean;
  id: number;
  createdAt: Date;
  customerId: string;
  customerName: string;
  lines: { product: string; quantity: number }[];
  /** Centavos; subtotal plus Delivery fee. */
  total: number;
  status: string;
  /** Worked out from the status: there is no stored payment status. */
  paymentLabel: PaymentLabel;
  /** The Customer asked to cancel and a person has yet to decide. */
  cancelRequested?: boolean;
  /** Dispatched with a failed delivery not yet rebooked: the Order is under Failed. */
  failedOpen?: boolean;
  /** The open failed delivery's reason; "Recipient unreachable" shows the Customer unreachable badge. */
  failedReason?: string | null;
  /** Lalamove's own booking is still out: Lalamove marks it delivered, or Staff mark it by hand (owner's decision, 2026-12-08). */
  lalamoveLive?: boolean;
  /** The courier's tracking page; Mark as delivered starts with it as the proof link while Lalamove's booking is out. */
  trackingUrl?: string | null;
  /** How the Customer pays; the status button needs it to know a Cash on Delivery Order is ready to pack. */
  paymentMethod?: string;
  /** When it was delivered or collected; with `windowExtended` it tells Delivered from Completed. */
  completedAt?: Date | null;
  /** A Manager extended the Return window to 48 hours. */
  windowExtended?: boolean;
  /** Where its Returns stand: an open one keeps it Delivered, one that ended completes it (2026-12-09). */
  returnState?: ReturnState;
  /** Centavos the Customer owes: the cash a Cash on Delivery delivery must collect. */
  amountDue?: number;
}

export interface OrderList {
  rows: OrderRow[];
  counts: Record<OrderTab, number>;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type OrderListResult = { ok: true; list: OrderList } | { ok: false };

/** The Orders list: every Order, newest first, with a count per status. */
export async function listOrders(sql: postgres.Sql, query: OrderQuery = {}): Promise<OrderList> {
  const tab = query.tab ?? "all";
  const pageSize = query.pageSize ?? ORDERS_PAGE_SIZE;
  const phase = sql.unsafe(PHASE_SQL);
  // Cash on Delivery Orders are hidden while COD_ENABLED is off (on since 2026-12-08): no tab counts or lists them.
  const shown = sql.unsafe(shownOrdersSql("o"));

  const grouped = await sql<{ phase: OrderPhase; count: number }[]>`
    select ${phase} as phase, count(*)::int as count from public.orders o where ${shown} group by 1`;

  const counts = Object.fromEntries(LIST_FILTERS.map((t) => [t, 0])) as Record<OrderTab, number>;

  for (const { phase: key, count } of grouped) {
    counts[key] += count;
    counts.all += count;
  }

  // A cancelled Return no longer counts: the Order is back to its own phase only.
  const [{ returned }] = await sql<{ returned: number }[]>`
    select count(distinct r.order_id)::int as returned from public.order_returns r
    join public.orders o on o.id = r.order_id
    where r.status <> 'cancelled' and ${shown}`;
  counts.returns = returned;

  // Read on its own: if CREOMS cannot read the requests yet, the Orders list still opens, without the filter.
  const waiting = await sql<{ order_id: number }[]>`select order_id from public.order_cancel_requests where status = 'waiting'`.catch((error) => {
    console.error("Orders could not read cancellation requests", error);
    return [] as { order_id: number }[];
  });
  const hiddenIds = waiting.length === 0 ? new Set<number>() : new Set((await sql<{ id: number }[]>`
    select o.id from public.orders o where o.id = any(${waiting.map((w) => w.order_id)}::int[]) and not (${shown})`).map((o) => o.id));
  const waitingIds = new Set(waiting.map((w) => w.order_id).filter((id) => !hiddenIds.has(id)));
  counts["cancel-requests"] = waitingIds.size;

  const totalPages = Math.max(1, Math.ceil(counts[tab] / pageSize));
  const page = Math.min(Math.max(1, query.page ?? 1), totalPages);

  const orders = await sql<Record<string, unknown>[]>`
    select o.id, o.created_at, o.status, o.customer_id, ${sql.unsafe(customerNameSql('c'))} as full_name,
      exists (select 1 from public.failed_deliveries f where f.order_id = o.id and f.rebooked_at is null) as failed_open,
      (select f.reason from public.failed_deliveries f where f.order_id = o.id and f.rebooked_at is null order by f.created_at desc limit 1) as failed_reason,
      ${sql.unsafe(lalamoveLiveSql("o"))} as lalamove_live, o.courier_tracking_url,
      o.subtotal_in_centavos + coalesce(o.delivery_fee_in_centavos, 0) as total,
      o.payment_method, coalesce(o.delivered_at, o.collected_at) as completed_at, o.refund_window_extended_at is not null as window_extended, ${sql.unsafe(RETURN_STATE_SQL)} as return_state,
      coalesce(o.total_in_centavos, o.subtotal_in_centavos + coalesce(o.delivery_fee_in_centavos, 0)) as amount_due
    from public.orders o
    join public.customers c on c.id = o.customer_id
    where ${shown} ${
      tab === "all"
        ? sql``
        : tab === "returns"
          ? sql`and exists (select 1 from public.order_returns r where r.order_id = o.id and r.status <> 'cancelled')`
          : tab === "cancel-requests"
            ? sql`and o.id = any(${[...waitingIds]}::int[])`
            : sql`and ${phase} = ${tab}`
    }
    order by o.created_at desc, o.id desc
    limit ${pageSize} offset ${(page - 1) * pageSize}`;

  const lines =
    orders.length === 0
      ? []
      : await sql<Record<string, unknown>[]>`
          select order_id, product_name, quantity from public.order_lines
          where order_id in ${sql(orders.map((o) => o.id as number))}
          order by id`;

  return {
    rows: orders.map((o) => ({
      id: o.id as number,
      createdAt: o.created_at as Date,
      customerId: o.customer_id as string,
      customerName: o.full_name as string,
      lines: lines
        .filter((l) => l.order_id === o.id)
        .map((l) => ({ product: l.product_name as string, quantity: l.quantity as number })),
      total: o.total as number,
      status: o.status as string,
      failedOpen: o.failed_open as boolean,
      failedReason: (o.failed_reason as string | null) ?? null,
      lalamoveLive: o.lalamove_live as boolean,
      trackingUrl: (o.courier_tracking_url as string | null) ?? null,
      paymentLabel: paymentStatusOf(o.status as string),
      cancelRequested: waitingIds.has(o.id as number),
      paymentMethod: o.payment_method as string | undefined,
      completedAt: o.completed_at as Date | null,
      windowExtended: o.window_extended as boolean,
      returnState: (o.return_state ?? null) as ReturnState,
      amountDue: o.amount_due as number | undefined,
    })),
    counts,
    page,
    pageSize,
    totalPages,
  };
}

/**
 * Like listOrders, but an unreachable database becomes `{ ok: false }` so the page can say so in
 * place instead of crashing into the framework's generic error page.
 */
export async function loadOrders(connect: () => postgres.Sql, query: OrderQuery): Promise<OrderListResult> {
  try {
    return { ok: true, list: await listOrders(connect(), query) };
  } catch (error) {
    console.error("Orders could not read the ecommerce database", error);
    return { ok: false };
  }
}

export interface OrderDetail extends CustomerOrder {
  paymentLabel: PaymentLabel;
  /** `deleted` is true once the storefront has soft-deleted the Customer: no profile link, no contact details. */
  customer: { id: string; name: string; deleted?: boolean };
  /** When the Customer's money arrived (online or marked paid); cancelling a paid Order refunds it, so a Manager decides. */
  paidAt?: Date | null;
  /** The refund of this Order's cancellation, once cancelled; absent when not loaded. */
  cancellationRefund?: CancellationRefund | null;
  /** Null for legacy Orders and Orders never marked paid. */
  paidBy: { id: string; name: string; at: Date } | null;
  /** The cash a Cash on Delivery Order's completion recorded (amount in centavos, time, Staff); null until then and for every other Order. */
  codCollection: { amountInCentavos: number; at: Date; byName: string } | null;
  /** Who packed the Order and when; null for legacy Orders and Orders not yet packed. */
  packedBy: { id: string; name: string; at: Date } | null;
  /** Null means No photo, including legacy delivered Orders. */
  deliveryPhotoFileId: string | null;
  /** When the retention job removed the photo; null if it never did, so No photo means it never had one. */
  deliveryPhotoRemovedAt: Date | null;
  /** Set only while the confirmation email has failed after retries; the reason never holds an email address. */
  emailFailures?: FailedEmail[];
  /** Whether this Order qualifies for free delivery under the rule saved when it was placed (#579); absent when not loaded. */
  freeDelivery?: FreeDeliveryRule;
  /** Dispatched with a failed delivery not yet rebooked: the Order's phase is Failed. Absent when not loaded. */
  failedOpen?: boolean;
  /** The open failed delivery's reason. Absent when not loaded. */
  failedReason?: string | null;
  /** When it was delivered or collected, and whether the Return window was extended: they tell Delivered from Completed. */
  completedAt?: Date | null;
  windowExtended?: boolean;
  /** Where its Returns stand: an open one keeps it Delivered, one that ended completes it (2026-12-09). */
  returnState?: ReturnState;
  /** Lalamove's own booking is still out: Lalamove marks it delivered, so Staff do not. */
  lalamoveLive?: boolean;
  /** The courier's delivery page Staff gave when marking a manual booking delivered (owner's decision, 2026-12-06). */
  deliveryProofUrl?: string | null;
  /** The booking share link Staff gave at dispatch; Mark as delivered uses it as the proof (owner's decision, 2026-12-09). */
  dispatchLink?: string | null;
  /** The live Lalamove fee the Customer saw at checkout, before free delivery; Staff confirm with it. Null when none was quoted. */
  lalamoveQuote?: number | null;
  /** The latest Xendit invoice, when the Customer paid or tried to pay online. */
  onlinePayment?: OnlinePayment | null;
  /** The latest Lalamove booking made from CREOMS; rider details are for Staff and Managers only. */
  lalamoveBooking?: LalamoveBookingView | null;
  /** Added by the Order page (a server file), never by `loadOrder`: this module also reaches the browser. Active Payment accounts that match how the Customer chose to pay (GCash only shows GCash accounts); empty for Cash on Delivery. */
  paymentAccounts?: PaymentAccountOption[];
}

export interface PaymentAccountOption { id: string; label: string; accountName: string; maskedNumber: string }

export interface OnlinePayment { status: string; amount: number; paidAt: Date | null; channel: string | null; needsManagerReview: boolean }
export interface LalamoveBookingView {
  id: string; status: string; price: number; shareLink: string | null; driver: { name: string | null; plate: string | null; phone: string | null } | null; bookedBy: string;
  /** When Lalamove ended this booking with no rider and the storefront moved the Order back to preparing (owner's decision, 2026-12-06). */
  noRiderAt?: string | null;
}

/** The refund of a cancelled paid Order, as the storefront records it; null when there is none or the table is not granted. */
export interface CancellationRefund {
  status: "waiting-destination" | "pending" | "succeeded" | "failed" | "manual-done"; amount: number; failureReason: string | null;
  /** The storefront's refund id and how it is sent: "manual" (by hand, since 2026-12-13) or an older Xendit rail. */
  id?: string; rail?: string;
  /** Where a Manager sends it by hand, in full. */
  account?: RefundAccount | null;
  /** The transfer's reference number once marked Refunded. */
  reference?: string | null;
}
async function cancellationRefundOf(sql: postgres.Sql, orderId: number): Promise<CancellationRefund | null> {
  try {
    const [{ present }] = await sql<{ present: boolean }[]>`select to_regclass(${'public.order_refunds'}) is not null as present`;
    if (!present) return null;
    const [row] = await sql<{ id: string; rail: string; status: CancellationRefund["status"]; amount_in_centavos: number; failure_reason: string | null;
      method: string | null; name: string | null; number: string | null; bank: string | null; source: string | null; reference: string | null }[]>`
      select r.id, r.rail, r.status, r.amount_in_centavos, r.failure_reason, r.destination_method as method,
        to_jsonb(r)->>'destination_account_name' as name, to_jsonb(r)->>'destination_account_number' as number,
        to_jsonb(r)->>'destination_bank_name' as bank, to_jsonb(r)->>'destination_source' as source, r.manual_reference as reference
      from public.order_refunds r
      where r.order_id = ${orderId} and r.source in ('cancellation', 'dispatched-cancellation') order by r.created_at desc limit 1`;
    if (!row) return null;
    // Read without refund-destination.ts (it needs node:crypto, and Order screens import this file in the browser).
    const method = (["gcash", "maya", "bank-transfer"] as const).find((m) => m === row.method) ?? null;
    const read = method && row.name && row.number ? { method, accountName: row.name, accountNumber: row.number, bankName: method === "bank-transfer" ? row.bank : null } : null;
    const source = ["request", "saved", "contact-number"].includes(row.source ?? "") ? row.source as RefundAccount["source"] : null;
    return { id: row.id, rail: row.rail, status: row.status, amount: row.amount_in_centavos, failureReason: row.failure_reason,
      account: read ? { ...read, source } : null, reference: row.reference };
  } catch {
    return null;
  }
}

/** The latest Xendit invoice; null when there is none or before the storefront grants the table. */
async function onlinePaymentOf(sql: postgres.Sql, orderId: number): Promise<OnlinePayment | null> {
  try {
    // Ask first, so a missing table never raises an error inside a caller's transaction.
    const [{ present }] = await sql<{ present: boolean }[]>`select to_regclass(${'public.order_xendit_invoices'}) is not null as present`;
    if (!present) return null;
    const [row] = await sql<{ status: string; amount_in_centavos: number; paid_at: Date | null; payment_channel: string | null; needs_manager_review: boolean }[]>`
      select status, amount_in_centavos, paid_at, payment_channel, needs_manager_review from public.order_xendit_invoices
      where order_id = ${orderId} order by (status in ('PAID', 'SETTLED')) desc, created_at desc limit 1`;
    return row ? { status: row.status, amount: row.amount_in_centavos, paidAt: row.paid_at, channel: row.payment_channel, needsManagerReview: row.needs_manager_review } : null;
  } catch {
    return null;
  }
}

/** The latest Lalamove booking; null when there is none or before the storefront grants the table. */
async function lalamoveBookingOf(sql: postgres.Sql, orderId: number): Promise<LalamoveBookingView | null> {
  try {
    // Ask first, so a missing table never raises an error inside a caller's transaction.
    const [{ present }] = await sql<{ present: boolean }[]>`select to_regclass(${'public.order_lalamove_bookings'}) is not null as present`;
    if (!present) return null;
    const [row] = await sql<{ id: string; status: string; price_in_centavos: number; share_link: string | null; driver_name: string | null; driver_plate: string | null; driver_phone: string | null; booked_by_name: string; no_rider_at: string | null }[]>`
      select id, status, price_in_centavos, share_link, driver_name, driver_plate, driver_phone, booked_by_name, to_jsonb(b)->>'no_rider_at' as no_rider_at
      from public.order_lalamove_bookings b
      where order_id = ${orderId} order by created_at desc limit 1`;
    if (!row) return null;
    const driver = row.driver_name || row.driver_plate || row.driver_phone ? { name: row.driver_name, plate: row.driver_plate, phone: row.driver_phone } : null;
    return { id: row.id, status: row.status, price: row.price_in_centavos, shareLink: row.share_link, driver, bookedBy: row.booked_by_name, noRiderAt: row.no_rider_at ? new Date(row.no_rider_at).toISOString() : null };
  } catch {
    return null;
  }
}


export type OrderResult = { ok: true; order: OrderDetail | null } | { ok: false };

/** Status emails that failed after retries, oldest first. A sent, retrying or unknown email is not listed. */
export async function failedEmails(sql: postgres.Sql, orderId: number): Promise<FailedEmail[]> {
  try {
    // `occurrence` is "" for an event that happens once; two rejections are two rows (migration 0053, granted to the read-only role).
    const rows = await sql<{ kind: string; occurrence: string | null; reason: string | null }[]>`
      select e.kind, e.occurrence, e.reason from public.order_email_outcomes e
      where e.order_id = ${orderId} and e.status = 'failed' order by e.updated_at, e.kind`;
    return rows.filter((row) => isStatusEmailKind(row.kind))
      .map((row) => ({ kind: row.kind as StatusEmailKind, occurrence: isOccurrence(row.occurrence) ? row.occurrence : null, reason: safeReason(row.reason) }));
  } catch {
    return [];
  }
}

/** One Order with its Customer, or `order: null` if there is no such Order. */
export async function loadOrder(connect: () => postgres.Sql, orderId: number): Promise<OrderResult> {
  try {
    const sql = connect();
    const order = await getOrderById(sql, orderId);

    // A Cash on Delivery Order is hidden while COD_ENABLED is off (on since 2026-12-08): it opens as no such Order.
    if (!order || isHiddenPayment(order.paymentMethod)) return { ok: true, order: null };

    const [customer] = await sql<{ id: string; full_name: string; deleted: boolean; paid_by_id: string | null; paid_by_name: string | null; paid_at: Date | null; packed_by_id: string | null; packed_by_name: string | null; packed_at: string | null; delivery_photo_file_id: string | null; delivery_photo_removed_at: string | null; cod_amount: string | null; cod_at: string | null; cod_by_name: string | null; free_delivery: boolean; free_delivery_threshold: number | null; lalamove_quote: number | null; failed_open: boolean; failed_reason: string | null; lalamove_live: boolean; delivery_proof_url: string | null; dispatch_link: string | null; completed_at: Date | null; window_extended: boolean; return_state: ReturnState }[]>`
      select c.id, ${sql.unsafe(customerNameSql('c'))} as full_name, (to_jsonb(c)->>'deleted_at' is not null) as deleted, o.paid_by_id, o.paid_by_name, o.paid_at,
        to_jsonb(o)->>'packed_by_id' as packed_by_id, to_jsonb(o)->>'packed_by_name' as packed_by_name,
        to_jsonb(o)->>'packed_at' as packed_at,
        to_jsonb(o)->>'cod_collected_amount_in_centavos' as cod_amount, to_jsonb(o)->>'cod_collected_at' as cod_at, to_jsonb(o)->>'cod_collected_by_name' as cod_by_name,
        to_jsonb(o)->>'delivery_photo_file_id' as delivery_photo_file_id,
        to_jsonb(o)->>'delivery_photo_removed_at' as delivery_photo_removed_at,
        coalesce((to_jsonb(o)->>'free_delivery')::boolean, false) as free_delivery,
        (to_jsonb(o)->>'free_delivery_threshold_in_centavos')::bigint::float8 as free_delivery_threshold,
        (to_jsonb(o)->>'lalamove_quote_in_centavos')::int as lalamove_quote,
        exists (select 1 from public.failed_deliveries f where f.order_id = o.id and f.rebooked_at is null) as failed_open,
        (select f.reason from public.failed_deliveries f where f.order_id = o.id and f.rebooked_at is null order by f.created_at desc limit 1) as failed_reason,
        ${sql.unsafe(lalamoveLiveSql("o"))} as lalamove_live,
        to_jsonb(o)->>'delivery_proof_url' as delivery_proof_url, to_jsonb(o)->>'courier_tracking_url' as dispatch_link,
        coalesce(o.delivered_at, o.collected_at) as completed_at, o.refund_window_extended_at is not null as window_extended, ${sql.unsafe(RETURN_STATE_SQL)} as return_state
      from public.orders o
      join public.customers c on c.id = o.customer_id
      where o.id = ${orderId}`;

    return {
      ok: true,
      order: {
        ...order,
        paymentLabel: paymentStatusOf(order.status),
        packedBy: customer.packed_by_id && customer.packed_by_name && customer.packed_at
          ? { id: customer.packed_by_id, name: customer.packed_by_name, at: new Date(customer.packed_at) }
          : null,
        deliveryPhotoFileId: customer.delivery_photo_file_id,
        deliveryPhotoRemovedAt: customer.delivery_photo_removed_at ? new Date(customer.delivery_photo_removed_at) : null,
        freeDelivery: await freeDeliveryRule(sql, { freeDelivery: customer.free_delivery, thresholdInCentavos: customer.free_delivery_threshold }, order.subtotal),
        emailFailures: await failedEmails(sql, orderId),
        lalamoveQuote: customer.lalamove_quote,
        failedOpen: customer.failed_open,
        failedReason: customer.failed_reason,
        completedAt: customer.completed_at,
        windowExtended: customer.window_extended,
        returnState: customer.return_state,
        lalamoveLive: customer.lalamove_live,
        deliveryProofUrl: customer.delivery_proof_url?.startsWith("https://") ? customer.delivery_proof_url : null,
        dispatchLink: customer.dispatch_link?.startsWith("https://") ? customer.dispatch_link : null,
        onlinePayment: await onlinePaymentOf(sql, orderId),
        cancellationRefund: order.status === "cancelled" && customer.paid_at ? await cancellationRefundOf(sql, orderId) : null,
        lalamoveBooking: await lalamoveBookingOf(sql, orderId),
        customer: { id: customer.id, name: customer.full_name, deleted: customer.deleted },
        codCollection: customer.cod_amount !== null && customer.cod_at && customer.cod_by_name && Number.isSafeInteger(Number(customer.cod_amount))
          ? { amountInCentavos: Number(customer.cod_amount), at: new Date(customer.cod_at), byName: customer.cod_by_name }
          : null,
        paidAt: customer.paid_at ? new Date(customer.paid_at) : null,
        paidBy: customer.paid_by_id && customer.paid_by_name && customer.paid_at
          ? { id: customer.paid_by_id, name: customer.paid_by_name, at: customer.paid_at }
          : null,
      },
    };
  } catch (error) {
    console.error("Orders could not read the ecommerce database", error);
    return { ok: false };
  }
}
