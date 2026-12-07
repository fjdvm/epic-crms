import { COD_ENABLED } from "./payment-methods";

/**
 * The reasons Staff pick from, as designed in the Figma "Fulfilment · Failed delivery" frame, plus "Recipient unreachable"
 * (owner's decision, 2026-12-07).
 */
export const FAILED_REASONS = [
  "Recipient unreachable",
  "Customer not home",
  "Wrong or incomplete address",
  "Refused to pay COD",
  "Refused the item",
  "Damaged in transit",
] as const;

/**
 * Failed deliveries the Customer caused (owner's decision, 2026-12-07). One set for two rules: cancelling after one keeps the
 * delivery fee (`keptDeliveryFee`), and it flags the Customer for Staff and Managers (`failedDeliveryFlag`). Damaged in transit
 * and No rider found are the shop's or the courier's, so they refund in full and flag no one. "Refused to pay COD" stays out,
 * as before. The storefront keeps the same list (`CUSTOMER_FAULT_REASONS`) for the refund it issues.
 */
export const CUSTOMER_CAUSED: ReadonlySet<string> = new Set(["Recipient unreachable", "Customer not home", "Wrong or incomplete address", "Refused the item"]);

/** The Customer-caused failure shown on the Customer Profile, the Order page and the Orders list (badge only, never blocks). */
export interface FailedDeliveryFlag { orderId: number; reason: string; at: string }

/** "Earlier failed delivery: <reason> on Order #N". */
export function flagText(flag: FailedDeliveryFlag): string {
  return `Earlier failed delivery: ${flag.reason} on Order #${flag.orderId}`;
}

/** The latest Customer-caused failure on another of the Customer's Orders; `flags` are newest first. */
export function flagFor(flags: readonly FailedDeliveryFlag[] | undefined, orderId?: number): FailedDeliveryFlag | null {
  return flags?.find((flag) => flag.orderId !== orderId) ?? null;
}

/** The reasons Staff are offered; Cash on Delivery's is hidden while COD is (2026-12-06), but older records keep it. */
export const REASON_CHOICES: readonly string[] = COD_ENABLED ? FAILED_REASONS : FAILED_REASONS.filter((reason) => reason !== "Refused to pay COD");

/**
 * `request-cancellation`: the cancellation with refund waits for a Manager in Approvals, opened when the failure was recorded
 * (owner's decision, 2026-12-07); every failure recorded since takes it. `rebook` is kept for older attempts, and the only
 * rebook now is Lalamove's no-rider ending, which sends the Order back to To ship (#898). `await-customer` is kept for failures recorded on
 * 2026-12-06, when the Customer chose between a refund and a paid redelivery.
 */
export type NextStep = "rebook" | "request-cancellation" | "await-customer";


/** Lalamove's reason when the rider could not reach the recipient after pickup; the storefront saves it. */
export const LALAMOVE_FAILED_REASON = "Recipient unreachable";

/** The badge on an Order whose open failed delivery was the rider not reaching the Customer (owner's decision, 2026-12-07). */
export const UNREACHABLE_BADGE = "Customer unreachable";

/** Recipient unreachable opens no cancellation: the Customer chooses a refund request or a Ticket. */
export function isUnreachable(reason: string | null | undefined): boolean {
  return reason === LALAMOVE_FAILED_REASON;
}

/** One failed attempt as the screen shows it; the storefront keeps these after rebooking. */
export interface FailedAttempt {
  id: string;
  orderId: number;
  reason: string;
  nextStep: NextStep;
  /** Who reported it: Staff recorded it, or Lalamove's own report after pickup. */
  source: "staff" | "lalamove";
  customerMessage: string;
  staffName: string;
  createdAt: string;
  disposition: "restock" | "write-off" | null;
  disposedAt: string | null;
  rebookedAt: string | null;
  courier: { name: string; trackingUrl: string } | null;
}

/** Plain rows from `loadFailedDeliveryHistory`, as strings the browser can take. */
export function toAttempts(rows: readonly Record<string, unknown>[]): FailedAttempt[] {
  const iso = (v: unknown) => (v ? new Date(v as string | Date).toISOString() : null);
  return rows.map((r) => ({
    id: String(r.id), orderId: Number(r.order_id), reason: String(r.reason),
    nextStep: r.next_step === "request-cancellation" || r.next_step === "await-customer" ? r.next_step : "rebook",
    source: r.source === "lalamove" ? "lalamove" : "staff",
    customerMessage: String(r.customer_message), staffName: String(r.staff_name),
    createdAt: iso(r.created_at) as string,
    disposition: r.disposition === "restock" || r.disposition === "write-off" ? r.disposition : null,
    disposedAt: iso(r.disposed_at), rebookedAt: iso(r.rebooked_at),
    courier: r.courier && typeof r.courier === "object" ? (r.courier as FailedAttempt["courier"]) : null,
  }));
}

/** The attempt still waiting on Staff: not rebooked, and its stock not yet handled. */
export function openAttempt(attempts: readonly FailedAttempt[], orderId: number): FailedAttempt | null {
  return [...attempts].reverse().find((a) => a.orderId === orderId && !a.rebookedAt) ?? null;
}

/** The message Staff start from; they can edit it before it is sent. There is no redelivery, so it says "order again". */
export function defaultMessage(firstName: string, orderId: number, step: NextStep, reason?: string): string {
  if (isUnreachable(reason)) {
    return `Hi ${firstName}! Our rider couldn't reach you at the delivery address for Order #${orderId}, so it is coming back to us. Your payment is safe and nothing has been refunded yet. Open your order to request a refund or raise a ticket. Salamat!`;
  }
  const plan = step === "rebook"
    ? "We will book another rider and email you their details. Salamat!"
    : "We will cancel it and refund your payment once a manager approves, and email you when it's done. You're welcome to order again anytime. Salamat!";
  return `Hi ${firstName}! Our courier tried to deliver Order #${orderId} but could not complete it. ${plan}`;
}

/** What the Customer's earlier attempts say, for the history card. */
export function historySummary(attempts: readonly FailedAttempt[], orderId: number) {
  const before = attempts.filter((a) => a.orderId !== orderId);
  return {
    failedBefore: before.length,
    refusedCod: attempts.filter((a) => a.reason === "Refused to pay COD").length,
    reasons: before.map((a) => a.reason),
    total: attempts.length,
  };
}
