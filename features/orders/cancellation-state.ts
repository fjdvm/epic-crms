import { database } from "@/lib/db";
import { crmsDatabase } from "@/lib/crms-db";

import { keptDeliveryFee } from "./delivery-fee-kept";

/** Where a dispatched Order's cancellation request stands, as the Order page shows it. */
export interface CancellationState {
  requestId: string;
  status: "waiting-manager" | "waiting-ceo" | "approved" | "declined" | "cancelled";
  reason: string;
  declineReason: string | null;
  stockOutcome: "restock" | "write-off" | null;
  refundMethod: string | null;
  requestedBy: string;
  /** The delivery fee the refund keeps after a failed delivery the Customer caused; null when it refunds in full. */
  feeKept: { reason: string; amount: number } | null;
  /**
   * What Xendit will refund: what was paid, less refunds already sent or on the way, less a kept fee, never below zero.
   * The storefront refunds the same; null when it cannot be read (the dialogs then fall back to the Order total).
   */
  refundAmount: number | null;
}

/** The latest request on this Order, or null when there is none or CREOMS cannot read it (the page then offers a new one). */
export async function loadCancellationState(orderId: number): Promise<CancellationState | null> {
  try {
    const [row] = await database()`select id, status, reason, stock_outcome, refund_method, actor_name from public.order_cancellations
      where order_id = ${orderId} order by created_at desc limit 1`;
    if (!row) return null;
    const [step] = await crmsDatabase()`select status, decline_reason from crms.approval_requests where id = ${row.id}`;
    const status = row.status === "cancelled" ? "cancelled" : (step?.status ?? "waiting-manager");
    const [failed] = await database()`select f.reason, o.delivery_fee_in_centavos from public.orders o
      left join lateral (select reason from public.failed_deliveries where order_id = o.id and rebooked_at is null
        order by created_at desc limit 1) f on true where o.id = ${orderId}`;
    const fee = keptDeliveryFee({ reason: failed?.reason ?? null, deliveryFeeInCentavos: failed?.delivery_fee_in_centavos ?? null });
    if (!["waiting-manager", "waiting-ceo", "approved", "declined", "cancelled"].includes(status)) return null;
    return {
      requestId: String(row.id), status, reason: String(row.reason), declineReason: step?.decline_reason ?? null,
      stockOutcome: row.stock_outcome ?? null, refundMethod: row.refund_method ?? null, requestedBy: String(row.actor_name ?? "Staff"),
      feeKept: fee > 0 ? { reason: String(failed.reason), amount: fee } : null,
      refundAmount: await refundLeft(orderId, fee),
    };
  } catch {
    return null;
  }
}

/** Paid (the paid Xendit invoice, else the Order total) less refunds that did not fail and the kept fee; null if unreadable. */
async function refundLeft(orderId: number, kept: number): Promise<number | null> {
  try {
    const [row] = await database()`select
        coalesce((select coalesce(i.paid_amount_in_centavos, i.amount_in_centavos) from public.order_xendit_invoices i
          where i.order_id = o.id and i.status in ('PAID', 'SETTLED') order by i.paid_at desc nulls last limit 1),
          coalesce(o.total_in_centavos, o.subtotal_in_centavos + coalesce(o.delivery_fee_in_centavos, 0))) as paid,
        (select coalesce(sum(r.amount_in_centavos), 0) from public.order_refunds r where r.order_id = o.id and r.status <> 'failed') as committed
      from public.orders o where o.id = ${orderId}`;
    if (!row) return null;
    return Math.max(0, Number(row.paid) - Number(row.committed) - kept);
  } catch {
    return null;
  }
}
