import { describe, expect, test } from "vitest";

import { orderLabel } from "@/features/customer-profiles/rules";
import { isPrepaid, refundDestination } from "@/features/orders/payment-methods";
import { channelOf } from "@/features/orders/transactions-ledger";
import { checkDestination } from "@/features/returns/refund-destination";

describe("QR Ph Orders from the storefront's checkout (owner's decision, 2026-12-12)", () => {
  test("are prepaid online Orders, labelled QR Ph", () => {
    expect(isPrepaid("qrph")).toBe(true);
    expect(orderLabel("qrph")).toBe("QR Ph");
    // Older Orders keep their own methods.
    expect(isPrepaid("gcash")).toBe(true);
    expect(orderLabel("gcash")).toBe("GCash");
  });

  test("are refunded by payout to the Customer's account", () => {
    expect(refundDestination("qrph")).toBe("payout to the Customer's account");
  });

  test("show as QR Ph on Transactions", () => {
    expect(channelOf("QRPH", null, "payment")).toEqual({ label: "QR Ph", method: "qrph", logo: null });
  });

  test("QR Ph is a way to pay, never a refund account", () => {
    expect(checkDestination({ method: "qrph", accountName: "Jane Doe", accountNumber: "09171234567" })).toMatchObject({ ok: false });
  });
});
