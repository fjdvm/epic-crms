import { expect, it } from "vitest";

import { keptDeliveryFee } from "@/features/orders/delivery-fee-kept";
import { CUSTOMER_CAUSED, FAILED_REASONS, nextStepFor, REASON_CHOICES } from "@/features/orders/failed-delivery";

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

it("offers Staff Recipient unreachable and No rider found, and hides Refused to pay COD while COD is off", () => {
  expect(REASON_CHOICES).toEqual(["Recipient unreachable", "Customer not home", "Wrong or incomplete address", "Refused the item", "Damaged in transit", "No rider found"]);
});

it("rebooks only after No rider found; every other failure is cancelled with a refund", () => {
  expect(nextStepFor("No rider found")).toBe("rebook");
  for (const reason of FAILED_REASONS.filter((r) => r !== "No rider found")) expect(nextStepFor(reason)).toBe("request-cancellation");
});
