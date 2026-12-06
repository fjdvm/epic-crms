import { CUSTOMER_CAUSED } from "./failed-delivery";

/**
 * The delivery fee the shop keeps for this failed-delivery reason; 0 when the Customer did not cause it (owner's decision,
 * 2026-12-07: a Customer-caused failure refunds the items and keeps the fee; Damaged in transit or No rider found refunds
 * in full). The storefront applies the same rule when it refunds (`lib/refunds/cancellation-refund.ts`); this copy shows
 * the amount before a Manager decides.
 */
export function keptDeliveryFee(input: { reason: string | null; deliveryFeeInCentavos: number | null }): number {
  return input.reason !== null && CUSTOMER_CAUSED.has(input.reason) ? input.deliveryFeeInCentavos ?? 0 : 0;
}
