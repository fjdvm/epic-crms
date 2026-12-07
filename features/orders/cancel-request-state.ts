import { database } from "@/lib/db";

/** A Customer's cancellation request on a To ship Order, as the Order page shows it. A Manager decides it. */
export interface CancelRequestState {
  requestId: string;
  status: "waiting" | "approved" | "declined" | "withdrawn";
  reason: string;
  requestedBy: string;
  requestedAt: Date;
  declineReason: string | null;
  decidedBy: string | null;
  /** The Order was paid, so approving refunds it through Xendit. */
  paid: boolean;
}

/**
 * The statuses a Customer's cancel request can be on: To pay (an old request from before 2026-12-06) and To ship before packing,
 * which is `paid`, or Cash on Delivery `confirmed`. A paid Order is the usual one (found live in epic-crms#927: it was missing,
 * so Staff saw Pack order and no notice while a request waited).
 */
export const CANCEL_REQUEST_STATUSES: readonly string[] = ["placed", "confirmed", "awaiting payment", "paid"];

/** The latest request on this Order, or null when there is none or CREOMS cannot read it (the Order then shows no request). */
export async function loadCancelRequest(orderId: number): Promise<CancelRequestState | null> {
  try {
    const [row] = await database()`select r.id, r.status, r.reason, r.requested_by_name, r.created_at, r.decline_reason, r.decided_by_name, o.paid_at
      from public.order_cancel_requests r join public.orders o on o.id = r.order_id where r.order_id = ${orderId} order by r.created_at desc limit 1`;
    if (!row) return null;
    return { requestId: String(row.id), status: row.status, reason: String(row.reason), requestedBy: String(row.requested_by_name),
      requestedAt: new Date(row.created_at), declineReason: row.decline_reason ?? null, decidedBy: row.decided_by_name ?? null, paid: row.paid_at != null };
  } catch {
    return null;
  }
}
