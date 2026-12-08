import { expect, it } from "vitest";

import { currentBalance } from "@/features/orders/transactions-ledger";
import { refundedThroughXendit } from "@/features/orders/shop-balance";

const refund = (amountInCentavos: number, over: Partial<Parameters<typeof refundedThroughXendit>[0][number]> = {}) => ({
  rail: "xendit-refund" as const, status: "succeeded" as const, amountInCentavos,
  createdAt: "2026-12-07T10:00:00Z", settledAt: "2026-12-07T10:05:00Z", ...over,
});

it("counts only refunds Xendit sent and settled, since the last sync", () => {
  const since = new Date("2026-12-07T12:00:00Z");
  const refunds = [
    refund(10_000, { settledAt: "2026-12-07T13:00:00Z" }),
    refund(20_000, { rail: "xendit-payout", settledAt: "2026-12-07T14:00:00Z" }),
    refund(40_000),                                                       // settled before the sync: already in Xendit's balance
    refund(80_000, { status: "pending", settledAt: null }),                // not sent yet
    refund(160_000, { rail: "manual", status: "manual-done", settledAt: "2026-12-07T15:00:00Z" }), // by hand, not through Xendit
  ];
  expect(refundedThroughXendit(refunds, since)).toBe(30_000);
  expect(refundedThroughXendit(refunds, null)).toBe(70_000);
});

it("the Balance is the synced balance plus the shop's movements since, or the movements alone before a sync", () => {
  const xendit = { balanceInCentavos: 100_000, testMode: true, truncated: false, syncedAt: new Date(), syncedByName: "Mario Cruz", linesSyncedAt: null };
  expect(currentBalance({ xendit, shopMovement: 2_500 })).toBe(102_500);
  expect(currentBalance({ xendit, shopMovement: null })).toBe(100_000);
  expect(currentBalance({ xendit: null, shopMovement: 2_500 })).toBe(2_500);
  expect(currentBalance({ xendit: null, shopMovement: null })).toBeNull();
});
