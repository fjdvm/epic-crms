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
    };
  } catch {
    return null;
  }
}
