import { PILL } from "@/features/tickets/pill";

/**
 * Where an Order is, as the storefront and CREOMS both name it (owner's decision, 2026-12-06). Worked out from the
 * stored status, the payment method and an open failed delivery; never stored. The storefront's
 * `lib/orders/order-view.ts` (`orderPhaseOf`) holds the same rules for the Customer.
 */
export const ORDER_PHASES = [
  { key: "to-pay", label: "To pay" },
  { key: "to-ship", label: "To ship" },
  { key: "to-receive", label: "To receive" },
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
  completed: PILL.green,
  failed: PILL.red,
  cancelled: PILL.grey,
};

const COMPLETED = ["delivered", "collected", "received"];

export type PhaseInput = { status: string; paymentMethod?: string; failedOpen?: boolean };

/**
 * To pay: not yet cleared to ship. A GCash, Maya or bank Order until it is paid; a Cash on Delivery Order while
 * `placed`, until Staff confirm it. To ship: `paid`, `preparing`, or Cash on Delivery `confirmed`. To receive:
 * `dispatched` or `ready for pickup`. Failed: `dispatched` with a failed delivery not yet rebooked.
 */
export function phaseOf({ status, paymentMethod, failedOpen = false }: PhaseInput): OrderPhase {
  if (status === "cancelled") return "cancelled";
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
export const PHASE_SQL = `case
  when o.status = 'cancelled' then 'cancelled'
  when o.status in ('delivered', 'collected', 'received') then 'completed'
  when o.status = 'dispatched' and exists (
    select 1 from public.failed_deliveries f where f.order_id = o.id and f.rebooked_at is null
  ) then 'failed'
  when o.status in ('dispatched', 'ready for pickup') then 'to-receive'
  when o.status in ('paid', 'preparing') then 'to-ship'
  when o.status = 'confirmed' and o.payment_method = 'cash-on-delivery' then 'to-ship'
  else 'to-pay'
end`;
