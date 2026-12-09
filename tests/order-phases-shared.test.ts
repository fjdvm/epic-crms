import { describe, expect, it } from "vitest";

import { phaseOf } from "@/features/orders/order-phase";

import table from "./fixtures/order-phases.json";

/**
 * The same table sits in the storefront (brenraphaels-ecommerce __tests__/fixtures/order-phases.json), where
 * `orderPhaseOf` must give the same answers, so a Customer and the shop always name an Order's phase alike.
 */
describe("the Order phase both apps share", () => {
  it.each(table.cases)("$status · $paymentMethod · failed $failedOpen · $completedAgoHours h · extended $extended · return $returnState → $phase", (row) => {
    const { status, paymentMethod, failedOpen, phase } = row;
    const { completedAgoHours, extended, returnState } = row as { completedAgoHours?: number | null; extended?: boolean; returnState?: "open" | "closed" };
    const now = Date.now();
    const completedAt = completedAgoHours == null ? null : new Date(now - completedAgoHours * 3600e3);
    expect(phaseOf({ status, paymentMethod, failedOpen, completedAt, windowExtended: extended, returnState }, now)).toBe(phase);
  });
});
