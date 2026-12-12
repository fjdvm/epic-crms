/**
 * The ways a Customer pays before the Order ships, all on Xendit's page. QR Ph is the one the storefront's checkout
 * offers (owner's decision, 2026-12-12); GCash, Maya and bank transfer are retired there but stay on older Orders.
 */
export const PREPAID_METHODS = ["qrph", "gcash", "maya", "bank-transfer"] as const;
export type PrepaidMethod = (typeof PREPAID_METHODS)[number];
export type PaymentMethod = PrepaidMethod | "cash-on-delivery";

export const isPrepaid = (method: string): method is PrepaidMethod => (PREPAID_METHODS as readonly string[]).includes(method);

/** After this many rejected proofs, only a Manager can approve the Order. */
export const MANAGER_AFTER_REJECTIONS = 3;

// A QR Ph payment has no wallet to refund against: Xendit pays it out to the account the Customer gives.
const REFUND_LABELS: Record<PrepaidMethod, string> = { qrph: "payout to the Customer's account", gcash: "GCash", maya: "Maya", "bank-transfer": "bank transfer" };

/** A refund goes back the way the Customer paid; Cash on Delivery has nothing to send back. */
export function refundDestination(method: string): string | null {
  return isPrepaid(method) ? REFUND_LABELS[method] : null;
}

/**
 * Cash on Delivery is offered again (owner's decision, 2026-12-08, after being hidden on 2026-12-06): CREOMS shows COD
 * Orders, payments, flags and settings everywhere. Turning this off hides them all again; saved rows are kept.
 */
export const COD_ENABLED = true;

/** An Order CREOMS keeps out of sight: one paid by Cash on Delivery while COD is hidden. */
export const isHiddenPayment = (method: string): boolean => !COD_ENABLED && method === "cash-on-delivery";

/** SQL condition for the Orders CREOMS shows, on the orders table under `alias`. */
export const shownOrdersSql = (alias = "o"): string =>
  COD_ENABLED ? "true" : `${alias}.payment_method <> 'cash-on-delivery'`;
