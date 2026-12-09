import { PILL } from "@/features/tickets/pill";

/**
 * Where an Order is, as the storefront and CREOMS both name it (owner's decision, 2026-12-06). Worked out from the
 * stored status, the payment method, an open failed delivery and, once delivered, `completedAt` and `windowExtended`
 * (the Return window); never stored. The storefront's
 * `lib/orders/order-view.ts` (`orderPhaseOf`) holds the same rules for the Customer.
 */
export const ORDER_PHASES = [
  { key: "to-pay", label: "To pay" },
  { key: "to-ship", label: "To ship" },
  { key: "to-receive", label: "To receive" },
  { key: "delivered", label: "Delivered" },
  { key: "completed", label: "Completed" },
  { key: "failed", label: "Failed" },
  { key: "cancelled", label: "Cancelled" },
] as const;

export type OrderPhase = (typeof ORDER_PHASES)[number]["key"];

export const PHASE_LABELS = Object.fromEntries(ORDER_PHASES.map(({ key, label }) => [key, label])) as Record<OrderPhase, string>;

export const PHASE_PILLS: Record<OrderPhase, string> = {
  "to-pay": PILL.amber,
  "to-ship": PILL.purple,
  "to-receive": PILL.blue,
  delivered: PILL.teal,
  completed: PILL.green,
  failed: PILL.red,
  cancelled: PILL.grey,
};

const COMPLETED = ["delivered", "collected", "received"];

/**
 * Where the Order's Returns stand (owner's decision, 2026-12-09). Open: one waits for a decision or its refund
 * (requested, approved, goods received), which keeps the Order Delivered past the window. Closed: one reached its end
 * (declined, by a Manager or the Lot check; refunded; or an old replaced one), which completes the Order. Null: none,
 * or only Returns the Customer cancelled, so the Return window decides. `RETURN_STATE_SQL` reads it in SQL.
 */
export type ReturnState = "open" | "closed" | null;

/** `completedAt` is when it was delivered or collected; `windowExtended` is a Manager's 48-hour Return window. */
export type PhaseInput = { status: string; paymentMethod?: string; failedOpen?: boolean; completedAt?: string | Date | null; windowExtended?: boolean; returnState?: ReturnState };

/**
 * To pay: not yet cleared to ship. A GCash, Maya or bank Order until it is paid; a Cash on Delivery Order while
 * `placed`, until Staff confirm it. To ship: `paid`, `preparing`, or Cash on Delivery `confirmed`. To receive:
 * `dispatched` or `ready for pickup`. Delivered: `delivered` or `collected` while the Return window (24 h, 48 h once
 * extended) is open, or while a Return is still open; `received`, a Return that reached its end, a closed window and no
 * recorded time read as Completed. Failed: `dispatched` with a failed delivery not yet rebooked.
 */
export function phaseOf({ status, paymentMethod, failedOpen = false, completedAt, windowExtended = false, returnState = null }: PhaseInput, now = Date.now()): OrderPhase {
  if (status === "cancelled") return "cancelled";
  if ((status === "delivered" || status === "collected") && returnState) return returnState === "open" ? "delivered" : "completed";
  if ((status === "delivered" || status === "collected") && completedAt) {
    const closes = new Date(completedAt).getTime() + (windowExtended ? 48 : 24) * 3600e3;
    if (closes > now) return "delivered";
  }
  if (COMPLETED.includes(status)) return "completed";
  if (status === "dispatched") return failedOpen ? "failed" : "to-receive";
  if (status === "ready for pickup") return "to-receive";
  if (status === "paid" || status === "preparing") return "to-ship";
  if (status === "confirmed" && paymentMethod === "cash-on-delivery") return "to-ship";
  return "to-pay";
}

/** Inside To ship, the step Staff act on: To pack until the storefront records the pack, then Packed. */
export function shipStep(order: PhaseInput): "To pack" | "Packed" | null {
  if (phaseOf(order) !== "to-ship") return null;
  return order.status === "preparing" ? "Packed" : "To pack";
}

/** What a status button or pill says: the phase, or To ship's own step, so Staff see what is next. */
export function phaseWord(order: PhaseInput): string {
  return shipStep(order) ?? PHASE_LABELS[phaseOf(order)];
}

/** A Cash on Delivery Order waiting in To pay for Staff to confirm it (and quote the delivery fee). */
export function awaitsConfirmation(order: PhaseInput): boolean {
  return order.status === "placed" && order.paymentMethod === "cash-on-delivery";
}

/**
 * The same rules in SQL, for counting and filtering the Orders list on the server. `o` is the `public.orders` alias.
 * tests/order-phase.test.ts checks every status and payment method against `phaseOf`.
 */
export const RETURN_STATE_SQL = `(case
  when exists (select 1 from public.order_returns r where r.order_id = o.id and r.status in ('requested', 'approved', 'goods received')) then 'open'
  when exists (select 1 from public.order_returns r where r.order_id = o.id and r.status in ('declined', 'refunded', 'replaced')) then 'closed'
end)`;

export const PHASE_SQL = `case
  when o.status = 'cancelled' then 'cancelled'
  when o.status in ('delivered', 'collected') and ${RETURN_STATE_SQL} = 'open' then 'delivered'
  when o.status in ('delivered', 'collected') and ${RETURN_STATE_SQL} = 'closed' then 'completed'
  when o.status in ('delivered', 'collected')
    and coalesce(o.delivered_at, o.collected_at) + (case when o.refund_window_extended_at is not null then interval '48 hours' else interval '24 hours' end) > now()
    then 'delivered'
  when o.status in ('delivered', 'collected', 'received') then 'completed'
  when o.status = 'dispatched' and exists (
    select 1 from public.failed_deliveries f where f.order_id = o.id and f.rebooked_at is null
  ) then 'failed'
  when o.status in ('dispatched', 'ready for pickup') then 'to-receive'
  when o.status in ('paid', 'preparing') then 'to-ship'
  when o.status = 'confirmed' and o.payment_method = 'cash-on-delivery' then 'to-ship'
  else 'to-pay'
end`;
