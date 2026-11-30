import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { codCollections } from "@/features/orders/cod-collections";
import {
  buildLedger, fromXendit, orderIdFromReference, parseTransactionPeriod, summarizeLedger, transactionRange,
} from "@/features/orders/transactions-ledger";
import type { XenditLedger, XenditTransaction } from "@/lib/storefront";

import { startTestDatabase, type TestDatabase } from "./ticket-database";

const xendit = (overrides: Partial<XenditTransaction> = {}): XenditTransaction => ({
  id: "txn_1", type: "PAYMENT", status: "SUCCESSFUL", amountInCentavos: 35_500, channelCode: "PH_GCASH", channelCategory: "EWALLET",
  referenceId: "order-5074", createdAt: new Date("2026-11-30T08:17:55Z"), ...overrides,
});
const ledger = (transactions: XenditTransaction[]): XenditLedger => ({ transactions, truncated: false, balanceInCentavos: 100_000_000, testMode: true });

describe("the Transactions ledger", () => {
  it("reads Xendit's lines in plain words and links each to its Order", () => {
    expect(fromXendit(xendit())).toEqual({
      id: "txn_1", createdAt: new Date("2026-11-30T08:17:55Z"), status: "successful", type: "payment",
      amount: 35_500, channel: "GCash", reference: "order-5074", orderId: 5074,
    });
    const topUp = fromXendit(xendit({ id: "txn_2", type: "TOPUP", channelCode: null, channelCategory: null, referenceId: "topupactivity-f47" }));
    expect(topUp).toMatchObject({ type: "top-up", channel: "—", reference: "topupactivity-f47", orderId: null });
    expect(fromXendit(xendit({ type: "REFUND", status: "FAILED" }))).toMatchObject({ type: "refund", status: "failed" });
    expect(fromXendit(xendit({ type: "DISBURSEMENT", status: "PENDING" }))).toMatchObject({ type: "payout", status: "pending" });
    expect(fromXendit(xendit({ type: "VAT" })).type).toBe("other");
    expect(orderIdFromReference("order-12-3")).toBe(12);
    expect(orderIdFromReference("topupactivity-1")).toBeNull();
  });

  it("adds Cash on Delivery to Xendit's lines, newest first, and totals only successful money", () => {
    const entries = buildLedger(
      ledger([
        xendit(),
        xendit({ id: "txn_2", amountInCentavos: 35_400, referenceId: "order-5073", createdAt: new Date("2026-11-30T07:22:40Z") }),
        xendit({ id: "txn_3", type: "TOPUP", amountInCentavos: 100_000_000, referenceId: "topup", createdAt: new Date("2026-11-29T14:16:09Z") }),
        xendit({ id: "txn_4", status: "FAILED", amountInCentavos: 99_900, createdAt: new Date("2026-11-28T00:00:00Z") }),
      ]),
      [{ orderId: 4001, collectedAt: new Date("2026-11-30T07:30:00Z"), amount: 52_000 }],
    );
    expect(entries.map((e) => e.id)).toEqual(["txn_1", "cod-4001", "txn_2", "txn_3", "txn_4"]);
    expect(entries[1]).toMatchObject({ type: "cod", channel: "Cash on delivery", reference: "order-4001", orderId: 4001 });
    expect(summarizeLedger(entries)).toEqual({
      topUp: { count: 1, centavos: 100_000_000 },
      cod: { count: 1, centavos: 52_000 },
      online: { count: 2, centavos: 70_900 },
    });
    // Either source can be missing; the other still lists.
    expect(buildLedger(null, [{ orderId: 1, collectedAt: new Date(), amount: 1 }])).toHaveLength(1);
    expect(buildLedger(ledger([xendit()]), null)).toHaveLength(1);
  });

  it("uses whole Philippine days for each period, and opens on 30 days", () => {
    const now = new Date("2026-11-30T08:00:00Z"); // 4 PM in Manila
    expect(transactionRange("today", now)).toEqual({ from: new Date("2026-11-29T16:00:00Z"), to: new Date("2026-11-30T16:00:00Z") });
    expect(transactionRange("7-days", now).from).toEqual(new Date("2026-11-23T16:00:00Z"));
    expect(transactionRange("30-days", now)).toEqual({ from: new Date("2026-10-31T16:00:00Z"), to: new Date("2026-11-30T16:00:00Z") });
    expect(transactionRange("all", now)).toEqual({});
    expect(parseTransactionPeriod("7-days")).toBe("7-days");
    expect(parseTransactionPeriod(["all"])).toBe("all");
    expect(parseTransactionPeriod("90-days")).toBe("30-days");
    expect(parseTransactionPeriod(undefined)).toBe("30-days");
  });
});

describe("COD collections", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await startTestDatabase();
    await db.sql`insert into customers (id, full_name, email) values ('c1', 'Ana Cruz', 'ana@example.test')`;
    await db.sql`insert into orders (customer_id, status, payment_method, subtotal_in_centavos, delivery_fee_in_centavos, delivered_at, cod_collected_amount_in_centavos, cod_collected_at) values
      ('c1', 'delivered', 'cash-on-delivery', 50000, 5000, '2026-11-20T02:00:00Z', 54000, '2026-11-20T02:05:00Z'),
      ('c1', 'received', 'cash-on-delivery', 30000, 5000, '2026-11-25T02:00:00Z', null, null),
      ('c1', 'dispatched', 'cash-on-delivery', 10000, 5000, null, null, null),
      ('c1', 'delivered', 'gcash', 10000, 5000, '2026-11-26T02:00:00Z', null, null),
      ('c1', 'delivered', 'cash-on-delivery', 10000, 0, '2026-09-01T02:00:00Z', null, null)`;
    await db.sql`insert into orders (customer_id, status, payment_method, subtotal_in_centavos, collected_at) values ('c1', 'collected', 'cash-on-delivery', 20000, '2026-11-27T02:00:00Z')`;
  }, 60_000);
  afterAll(async () => { await db.close(); });

  it("lists the cash collected in the period, newest first: the recorded amount, else the Order's total", async () => {
    const lines = await codCollections(db.sql, { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") });
    expect(lines.map((l) => [l.orderId, l.amount, l.collectedAt.toISOString()])).toEqual([
      [6, 20000, "2026-11-27T02:00:00.000Z"],
      [2, 35000, "2026-11-25T02:00:00.000Z"],
      [1, 54000, "2026-11-20T02:05:00.000Z"],
    ]);
    expect(await codCollections(db.sql)).toHaveLength(4);
  });
});
