import type postgres from "postgres";

import { customerNameSql } from "@/lib/deleted-customer";
import { parseCancelReason } from "@/features/orders/cancel-reasons";

import type { ReturnItem, ReturnRow, ReturnStatus } from "./returns";

/**
 * A paid Order's cancellation is a refund request (owner's request, 2026-12-13): it shows on Refund requests the moment
 * someone asks to cancel it (Staff's request, a Manager's own cancellation, or a Customer's To ship request), before or after
 * dispatch, and stays under Pending until the refund is sent. Unpaid and Cash on Delivery Orders refund nothing, so they
 * have none. Nothing is stored for it: each row is read from the cancellation itself and its refund, so it never goes stale.
 */
export type CancellationKind = "cancelled-order" | "cancelled-delivery";

/** One request to cancel a paid Order, whatever started it. */
export interface CancelRequestFact {
  orderId: number;
  /** After dispatch (`order_cancellations`) or before it (an approval, or the Customer's To ship request). */
  dispatched: boolean;
  state: "waiting" | "approved" | "declined" | "cancelled";
  reason: string | null;
  at: Date;
}

/** The refund a cancellation sent, from the storefront's `order_refunds`. */
export interface CancelRefundFact {
  orderId: number;
  dispatched: boolean;
  status: string;
  amount: number;
  at: Date;
}

export interface PaidOrderFact {
  orderId: number;
  status: string;
  customer: { id: string; name: string; deleted: boolean };
  /** What the Customer paid, in centavos. */
  paid: number;
  cancelReason: string | null;
  at: Date;
  items: ReturnItem[];
}

const REFUNDED = new Set(["succeeded", "manual-done"]);

/** The row's state as Refund requests shows it, in the Return statuses its tabs already list. */
function rowStatus(latest: CancelRequestFact | null, refund: CancelRefundFact | null): ReturnStatus {
  if (refund) return REFUNDED.has(refund.status) ? "refunded" : "approved";
  if (!latest) return "approved";
  if (latest.state === "declined") return "declined";
  if (latest.state === "waiting") return "requested";
  return "approved";
}

/** What the Status column says for a cancellation's refund request. */
export function cancellationStatusLabel(status: ReturnStatus, refund: CancelRefundFact | null): string {
  if (status === "requested") return "Waiting for a Manager";
  if (status === "declined") return "Cancellation declined";
  if (status === "refunded") return "Refunded";
  if (refund?.status === "failed") return "Refund failed";
  if (refund?.status === "waiting-destination") return "Waiting for account";
  return "Refund pending";
}

/** The rows, one per paid Order with a cancellation, newest first. */
export function cancellationRefundRows(orders: PaidOrderFact[], requests: CancelRequestFact[], refunds: CancelRefundFact[]): ReturnRow[] {
  const rows: ReturnRow[] = [];
  for (const order of orders) {
    const mine = requests.filter((request) => request.orderId === order.orderId).sort((a, b) => b.at.getTime() - a.at.getTime());
    const refund = refunds.filter((r) => r.orderId === order.orderId).sort((a, b) => b.at.getTime() - a.at.getTime())[0] ?? null;
    const latest = mine[0] ?? null;
    // A paid Order cancelled with no request on record (a Manager's own cancellation) still refunds: its refund, or the
    // Order itself, stands for the request.
    if (!latest && !refund && order.status !== "cancelled") continue;
    const status = rowStatus(latest, refund);
    const dispatched = latest?.dispatched ?? refund?.dispatched ?? false;
    const reason = latest?.reason?.trim() || order.cancelReason?.trim() || null;
    rows.push({
      id: -order.orderId,
      number: `Order #${order.orderId}`,
      orderId: order.orderId,
      customer: order.customer,
      status,
      preferredResolution: "refund",
      finalResolution: "refund",
      goodsRequired: null,
      requestedAt: latest?.at ?? refund?.at ?? order.at,
      amount: refund?.amount ?? order.paid,
      items: order.items,
      kind: dispatched ? "cancelled-delivery" : "cancelled-order",
      href: `/orders/${order.orderId}`,
      reason,
      reasonLabel: parseCancelReason(reason)?.label ?? null,
      statusLabel: cancellationStatusLabel(status, refund),
    });
  }
  return rows.sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
}

const PREPAID = ["qrph", "gcash", "maya", "bank-transfer"];

const approvalState = (status: string): CancelRequestFact["state"] | null =>
  status === "waiting-manager" || status === "waiting-ceo" ? "waiting"
    : status === "approved" || status === "executing" || status === "completed" ? "approved"
      : status === "declined" ? "declined" : null;

/**
 * Reads every paid Order's cancellation: the storefront's own records (cancellations after dispatch, the Customer's To ship
 * requests, refunds) and CREOMS's waiting or decided Staff requests. Read-only; the storefront and the approvals own them.
 */
export async function loadCancellationRefunds(shop: postgres.Sql, crms: postgres.Sql): Promise<ReturnRow[]> {
  const [dispatchedRows, customerRows, refundRows, approvalRows] = await Promise.all([
    shop<{ order_id: number; status: string; approval_status: string; reason: string | null; created_at: Date }[]>`
      select order_id, status, approval_status, reason, created_at from public.order_cancellations`,
    shop<{ order_id: number; status: string; reason: string | null; created_at: Date }[]>`
      select order_id, status, reason, created_at from public.order_cancel_requests where status <> 'withdrawn'`,
    shop<{ order_id: number; source: string; status: string; amount_in_centavos: number; created_at: Date }[]>`
      select order_id, source, status, amount_in_centavos, created_at from public.order_refunds
      where source in ('cancellation', 'dispatched-cancellation')`,
    crms<{ target_id: string; status: string; reason: string; requested_at: Date }[]>`
      select target_id, status, reason, requested_at from crms.approval_requests
      where action in ('order.cancel-paid', 'order.reject')`,
  ]);

  const requests: CancelRequestFact[] = [
    ...dispatchedRows.map((row) => ({
      orderId: Number(row.order_id), dispatched: true, reason: row.reason, at: new Date(row.created_at),
      state: (row.status === "cancelled" ? "cancelled" : row.status === "settling" ? "approved"
        : approvalState(row.approval_status) ?? "waiting") as CancelRequestFact["state"],
    })),
    ...customerRows.map((row) => ({
      orderId: Number(row.order_id), dispatched: false, reason: row.reason, at: new Date(row.created_at),
      state: (row.status === "waiting" ? "waiting" : row.status === "declined" ? "declined" : "approved") as CancelRequestFact["state"],
    })),
    ...approvalRows.flatMap((row) => {
      const state = approvalState(row.status);
      const orderId = Number(row.target_id);
      return state && Number.isSafeInteger(orderId) ? [{ orderId, dispatched: false, reason: row.reason, at: new Date(row.requested_at), state }] : [];
    }),
  ];
  const refunds: CancelRefundFact[] = refundRows.map((row) => ({
    orderId: Number(row.order_id), dispatched: row.source === "dispatched-cancellation", status: row.status,
    amount: Number(row.amount_in_centavos), at: new Date(row.created_at),
  }));

  const ids = [...new Set([...requests.map((r) => r.orderId), ...refunds.map((r) => r.orderId)])];
  const cancelledIds = (await shop<{ id: number }[]>`
    select id from public.orders where status = 'cancelled' and paid_at is not null and payment_method = any(${PREPAID})`).map((row) => Number(row.id));
  const all = [...new Set([...ids, ...cancelledIds])];
  if (all.length === 0) return [];

  // Paid only: a prepaid method the Customer paid (or a refund already on record).
  const orderRows = await shop<{
    id: number; status: string; customer_id: string; full_name: string; deleted: boolean; paid: number; cancel_reason: string | null;
    created_at: Date; paid_at: Date | null; payment_method: string;
  }[]>`
    select o.id, o.status, o.customer_id, ${shop.unsafe(customerNameSql("c"))} as full_name, (to_jsonb(c)->>'deleted_at' is not null) as deleted,
      coalesce(o.total_in_centavos, o.subtotal_in_centavos + coalesce(o.delivery_fee_in_centavos, 0)) as paid,
      o.cancel_reason, o.created_at, o.paid_at, o.payment_method
    from public.orders o join public.customers c on c.id = o.customer_id
    where o.id in ${shop(all)}`;
  const refunded = new Set(refunds.map((r) => r.orderId));
  const paidOrders = orderRows.filter((row) => PREPAID.includes(row.payment_method) && (row.paid_at !== null || refunded.has(Number(row.id))));
  if (paidOrders.length === 0) return [];

  const lineRows = await shop<{ order_id: number; id: number; product_name: string; size_label: string; quantity: number; price_in_centavos: number }[]>`
    select order_id, id, product_name, size_label, quantity, price_in_centavos from public.order_lines
    where order_id in ${shop(paidOrders.map((row) => Number(row.id)))} order by id`;
  const items = new Map<number, ReturnItem[]>();
  for (const line of lineRows) {
    const group = items.get(Number(line.order_id)) ?? [];
    group.push({ orderLineId: line.id, product: line.product_name, size: line.size_label, quantity: line.quantity, price: line.price_in_centavos });
    items.set(Number(line.order_id), group);
  }

  return cancellationRefundRows(
    paidOrders.map((row) => ({
      orderId: Number(row.id), status: row.status, paid: Number(row.paid), cancelReason: row.cancel_reason, at: new Date(row.created_at),
      customer: { id: row.customer_id, name: row.full_name, deleted: row.deleted }, items: items.get(Number(row.id)) ?? [],
    })),
    requests,
    refunds,
  );
}
