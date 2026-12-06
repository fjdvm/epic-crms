import { expect, it } from "vitest";

import { CUSTOMER_FAULT_REASONS, keptDeliveryFee } from "@/features/orders/delivery-fee-kept";
import { FAILED_REASONS } from "@/features/orders/failed-delivery";

it("keeps the delivery fee only for a failed delivery the Customer caused (same list as the storefront)", () => {
  expect(CUSTOMER_FAULT_REASONS).toEqual(["Customer not home", "Wrong or incomplete address", "Refused the item"]);
  for (const reason of CUSTOMER_FAULT_REASONS) {
    expect(FAILED_REASONS).toContain(reason);
    expect(keptDeliveryFee({ reason, deliveryFeeInCentavos: 12_000 })).toBe(12_000);
  }
  expect(keptDeliveryFee({ reason: "Damaged in transit", deliveryFeeInCentavos: 12_000 })).toBe(0);
  expect(keptDeliveryFee({ reason: "Refused to pay COD", deliveryFeeInCentavos: 12_000 })).toBe(0);
  expect(keptDeliveryFee({ reason: null, deliveryFeeInCentavos: 12_000 })).toBe(0);
  expect(keptDeliveryFee({ reason: "Customer not home", deliveryFeeInCentavos: 0 })).toBe(0);
  expect(keptDeliveryFee({ reason: "Customer not home", deliveryFeeInCentavos: null })).toBe(0);
});
