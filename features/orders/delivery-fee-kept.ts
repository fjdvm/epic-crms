/**
 * Failed-delivery reasons the Customer caused (owner's decision, 2026-12-06). Cancelling after one keeps the delivery fee,
 * because the rider's trip was paid for; any other reason refunds in full. The storefront applies the same rule when it
 * refunds (`lib/refunds/cancellation-refund.ts`); this copy shows the amount before a Manager decides.
 */
export const CUSTOMER_FAULT_REASONS: readonly string[] = ["Customer not home", "Wrong or incomplete address", "Refused the item", "Recipient unreachable"];

/** The delivery fee the shop keeps for this failed-delivery reason; 0 when the Customer did not cause it. */
export function keptDeliveryFee(input: { reason: string | null; deliveryFeeInCentavos: number | null }): number {
  return input.reason !== null && CUSTOMER_FAULT_REASONS.includes(input.reason) ? input.deliveryFeeInCentavos ?? 0 : 0;
}
