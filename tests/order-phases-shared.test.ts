import { describe, expect, it } from "vitest";

import { phaseOf } from "@/features/orders/order-phase";

import table from "./fixtures/order-phases.json";

/**
 * The same table sits in the storefront (brenraphaels-ecommerce __tests__/fixtures/order-phases.json), where
 * `orderPhaseOf` must give the same answers, so a Customer and the shop always name an Order's phase alike.
 */
describe("the Order phase both apps share", () => {
  it.each(table.cases)("$status · $paymentMethod · failed $failedOpen → $phase", ({ status, paymentMethod, failedOpen, phase }) => {
    expect(phaseOf({ status, paymentMethod, failedOpen })).toBe(phase);
  });
});
