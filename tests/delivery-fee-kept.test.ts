import { expect, it } from "vitest";

import { keptDeliveryFee } from "@/features/orders/delivery-fee-kept";
import { CUSTOMER_CAUSED, FAILED_REASONS, REASON_CHOICES } from "@/features/orders/failed-delivery";

it("keeps the delivery fee only for a failed delivery the Customer caused (same list as the storefront)", () => {
  expect([...CUSTOMER_CAUSED]).toEqual(["Recipient unreachable", "Customer not home", "Wrong or incomplete address", "Refused the item"]);
  for (const reason of CUSTOMER_CAUSED) {
    expect(FAILED_REASONS).toContain(reason);
    expect(keptDeliveryFee({ reason, deliveryFeeInCentavos: 12_000 })).toBe(12_000);
  }
  // Damaged in transit or no rider found: a full refund.
  expect(keptDeliveryFee({ reason: "Damaged in transit", deliveryFeeInCentavos: 12_000 })).toBe(0);
  expect(keptDeliveryFee({ reason: "No rider found", deliveryFeeInCentavos: 12_000 })).toBe(0);
  expect(keptDeliveryFee({ reason: "Refused to pay COD", deliveryFeeInCentavos: 12_000 })).toBe(0);
  expect(keptDeliveryFee({ reason: null, deliveryFeeInCentavos: 12_000 })).toBe(0);
  expect(keptDeliveryFee({ reason: "Customer not home", deliveryFeeInCentavos: 0 })).toBe(0);
  expect(keptDeliveryFee({ reason: "Customer not home", deliveryFeeInCentavos: null })).toBe(0);
});

it("offers Staff Recipient unreachable and, with COD on, Refused to pay COD", () => {
  expect(REASON_CHOICES).toEqual(FAILED_REASONS);
  expect(REASON_CHOICES).toContain("Recipient unreachable");
  expect(REASON_CHOICES).toContain("Refused to pay COD");
});
