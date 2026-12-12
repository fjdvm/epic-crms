import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { codCollections } from "@/features/orders/cod-collections";
import { loadPaidInvoices } from "@/features/orders/online-payments";
import {
  buildLedger, channelOf, fromXendit, ledgerTab, orderIdFromReference, parseTransactionPeriod, summarizeLedger, transactionRange,
} from "@/features/orders/transactions-ledger";
import type { RefundRow } from "@/features/orders/refunds";
import type { XenditTransaction } from "@/lib/storefront";

import { startTestDatabase, type TestDatabase } from "./ticket-database";

const xendit = (overrides: Partial<XenditTransaction> = {}): XenditTransaction => ({
  id: "txn_1", type: "PAYMENT", status: "SUCCESSFUL", amountInCentavos: 35_500, channelCode: "PH_GCASH", channelCategory: "EWALLET",
  referenceId: "order-5074", createdAt: new Date("2026-11-30T08:17:55Z"), ...overrides,
});
/** The saved copy of Xendit's lines the page reads. */
const ledger = (transactions: XenditTransaction[]): XenditTransaction[] => transactions;

describe("the Transactions ledger", () => {
  it("adds online payments the shop recorded when Xendit's list has no payment for that Order", () => {
    const paid = (orderId: number, at: string) => ({ invoiceId: `inv_${orderId}`, orderId, paidAt: new Date(at), amount: 35_300, channel: "GCASH" });
    const entries = buildLedger(
      ledger([xendit(), xendit({ id: "txn_2", referenceId: "order-5073-2", createdAt: new Date("2026-11-30T07:00:00Z") })]),
      [], null, [],
      [paid(5646, "2026-11-30T09:00:00Z"), paid(5074, "2026-11-30T08:17:50Z"), paid(5073, "2026-11-30T06:59:00Z")],
    );
    // 5074 and 5073 (a retry invoice) are on Xendit already, so only 5646 is added.
    expect(entries.map((e) => e.id)).toEqual(["invoice-inv_5646", "txn_1", "txn_2"]);
    expect(entries[0]).toMatchObject({
      type: "payment", status: "successful", amount: 35_300, channel: "GCash", method: "gcash", logo: "gcash",
      reference: "order-5646", orderId: 5646, source: "invoice",
    });
    expect(summarizeLedger(entries).online).toEqual({ count: 3, centavos: 106_300 });
    // Xendit unreachable: every recorded payment still shows.
    expect(buildLedger(null, [], null, [], [paid(5646, "2026-11-30T09:00:00Z"), paid(5074, "2026-11-30T08:00:00Z")]).map((e) => e.orderId)).toEqual([5646, 5074]);
  });

  it("reads Xendit's lines in plain words and links each to its Order", () => {
    expect(fromXendit(xendit())).toEqual({
      id: "txn_1", createdAt: new Date("2026-11-30T08:17:55Z"), status: "successful", type: "payment",
      amount: 35_500, channel: "GCash", method: "gcash", logo: "gcash", reference: "order-5074", orderId: 5074, source: "xendit",
    });
    const topUp = fromXendit(xendit({ id: "txn_2", type: "TOPUP", channelCode: null, channelCategory: null, referenceId: "topupactivity-f47" }));
    expect(topUp).toMatchObject({ type: "top-up", channel: "Xendit", method: "xendit", logo: "xendit", reference: "topupactivity-f47", orderId: null });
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
      cod: { count: 1, centavos: 52_000 },
      online: { count: 2, centavos: 70_900 },
      total: { count: 3, centavos: 122_900 },
    });
    // Either source can be missing; the other still lists.
    expect(buildLedger(null, [{ orderId: 1, collectedAt: new Date(), amount: 1 }])).toHaveLength(1);
    expect(buildLedger(ledger([xendit()]), null)).toHaveLength(1);
  });

  it("sorts every line into the tab it belongs to", () => {
    const tab = (type: string) => ledgerTab(fromXendit(xendit({ type })));
    expect(["PAYMENT", "DISBURSEMENT", "REFUND", "TOPUP", "VAT"].map(tab)).toEqual(["payment", "payout", "refund", "other", "other"]);
    expect(ledgerTab({ type: "cod" })).toBe("payment");
  });

  it("names each channel's method and logo, by code first and category second", () => {
    expect(channelOf("PH_PAYMAYA", "EWALLET", "payment")).toEqual({ label: "Maya", method: "maya", logo: "maya" });
    expect(channelOf("DD_BPI", "DIRECT_DEBIT", "payment")).toEqual({ label: "BPI", method: "bank", logo: "bpi" });
    expect(channelOf("PH_UBP", null, "payout")).toEqual({ label: "UnionBank", method: "bank", logo: "unionbank" });
    expect(channelOf("PH_ZYBANK", "BANK", "payout")).toEqual({ label: "PH_ZYBANK", method: "bank", logo: null });
    expect(channelOf(null, "CARDS", "payment")).toEqual({ label: "Card", method: "card", logo: null });
    expect(channelOf("ODD", null, "payment")).toEqual({ label: "ODD", method: "other", logo: null });
  });

  it("joins a Xendit refund or payout to its refund by reference, and keeps refunds Xendit has no line for", () => {
    const base: RefundRow = { refundId: "ref_1", source: "return", status: "succeeded", failureReason: null, returnId: 15, number: "RMA-15", orderId: 7,
      customer: "Maria Santos", amountInCentavos: 50_000, method: "bank-transfer", reference: "disb_1", settledBy: "Mario Cruz", refundedAt: new Date("2026-11-30T05:00:00Z") };
    const waiting: RefundRow = { ...base, refundId: "ref_2", status: "waiting-destination", number: "RMA-16", returnId: 16, method: null, reference: null };
    const entries = buildLedger(
      ledger([xendit({ id: "txn_p", type: "DISBURSEMENT", channelCode: "PH_BDO", referenceId: "ref_1" }), xendit({ id: "txn_w", type: "DISBURSEMENT", referenceId: "withdrawal" })]),
      [], [base, waiting],
    );
    const paidOut = entries.find((e) => e.id === "txn_p")!;
    expect(paidOut).toMatchObject({ type: "refund", orderId: 7, channel: "BDO", refund: base });
    expect(ledgerTab(paidOut)).toBe("refund");
    expect(entries.find((e) => e.id === "txn_w")).toMatchObject({ type: "payout" });
    expect(entries.find((e) => e.refund === waiting)).toMatchObject({ source: "refund", status: "pending", type: "refund", reference: "RMA-16", orderId: 7 });
    // When Xendit cannot be read, every refund still lists, from the storefront's own record.
    expect(buildLedger(null, null, [base, waiting]).map((e) => [e.status, e.source])).toEqual([["successful", "refund"], ["pending", "refund"]]);
  });

  it("dates a refund when it was made, not when its confirmation arrived", () => {
    const refund = { refundId: "ref_1", returnId: null, number: "Order #5642 cancelled", orderId: 5642, customer: "Ana Reyes",
      amountInCentavos: 36_600, method: "gcash", reference: "rfd-1", settledBy: "Mario Cruz", status: "succeeded" as const,
      refundedAt: new Date("2026-12-08T02:29:00Z"), createdAt: new Date("2026-12-07T10:23:00Z") };
    expect(buildLedger(null, [], [refund])[0].createdAt).toEqual(new Date("2026-12-07T10:23:00Z"));
    // A refund recorded on a Return only has no separate creation time.
    expect(buildLedger(null, [], [{ ...refund, refundId: undefined, createdAt: undefined }])[0].createdAt).toEqual(new Date("2026-12-08T02:29:00Z"));
  });

  it("lists Cash on Delivery still to collect as a pending payment that the money cards leave out", () => {
    const entries = buildLedger(null, [], null, [{ orderId: 9, createdAt: new Date("2026-11-30T01:00:00Z"), amount: 30_000 }]);
    expect(entries).toMatchObject([{ id: "cod-to-collect-9", status: "pending", type: "cod", method: "cod", source: "cod-to-collect", orderId: 9 }]);
    expect(summarizeLedger(entries).cod).toEqual({ count: 0, centavos: 0 });
  });

  it("uses whole Philippine days for each period, and opens on 30 days", () => {
    const now = new Date("2026-11-30T08:00:00Z"); // 4 PM in Manila
    expect(transactionRange("2026-11-30~2026-11-30", now)).toEqual({ from: new Date("2026-11-29T16:00:00Z"), to: new Date("2026-11-30T16:00:00Z") });
    expect(transactionRange("2026-11-24~2026-11-30", now).from).toEqual(new Date("2026-11-23T16:00:00Z"));
    expect(transactionRange(parseTransactionPeriod(undefined, now), now)).toEqual({ from: new Date("2026-10-31T16:00:00Z"), to: new Date("2026-11-30T16:00:00Z") });
    expect(parseTransactionPeriod("2026-11-24~2026-11-30", now)).toBe("2026-11-24~2026-11-30");
    // Old preset links open on their dates; anything else opens on 30 days.
    expect(parseTransactionPeriod("7-days", now)).toBe("2026-11-24~2026-11-30");
    expect(parseTransactionPeriod(["all"], now)).toBe("2026-11-01~2026-11-30");
    expect(parseTransactionPeriod(undefined, now)).toBe("2026-11-01~2026-11-30");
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

describe("paid online invoices", () => {
  let db: TestDatabase;
  beforeAll(async () => { db = await startTestDatabase(); }, 60_000);
  afterAll(async () => { await db.close(); });

  it("is empty until the storefront grants the table, then lists paid invoices in the period, newest first", async () => {
    expect(await loadPaidInvoices(db.sql)).toEqual([]);
    await db.sql`insert into customers (id, full_name, email) values ('c1', 'Ana Cruz', 'ana@example.test')`;
    await db.sql`insert into orders (customer_id, status, payment_method, subtotal_in_centavos) values
      ('c1', 'paid', 'gcash', 35300), ('c1', 'paid', 'maya', 33700), ('c1', 'to-pay', 'gcash', 10000)`;
    await db.sql`create table order_xendit_invoices (id text primary key, order_id integer not null, amount_in_centavos integer not null,
      status text not null, paid_at timestamptz, paid_amount_in_centavos integer, payment_channel text)`;
    await db.sql`insert into order_xendit_invoices (id, order_id, amount_in_centavos, status, paid_at, paid_amount_in_centavos, payment_channel) values
      ('inv_1', 1, 35300, 'PAID', '2026-12-07T23:28:00Z', 35300, 'GCASH'),
      ('inv_2', 2, 33700, 'SETTLED', '2026-12-07T12:51:00Z', null, 'PAYMAYA'),
      ('inv_3', 3, 10000, 'PENDING', null, null, null),
      ('inv_4', 3, 10000, 'EXPIRED', null, null, null),
      ('inv_5', 2, 33700, 'PAID', '2026-10-01T00:00:00Z', 33700, 'PAYMAYA')`;
    const lines = await loadPaidInvoices(db.sql, { from: new Date("2026-12-01T00:00:00Z"), to: new Date("2026-12-08T16:00:00Z") });
    expect(lines.map((l) => [l.invoiceId, l.orderId, l.amount, l.channel, l.paidAt.toISOString()])).toEqual([
      ["inv_1", 1, 35300, "GCASH", "2026-12-07T23:28:00.000Z"],
      ["inv_2", 2, 33700, "PAYMAYA", "2026-12-07T12:51:00.000Z"],
    ]);
    expect(await loadPaidInvoices(db.sql)).toHaveLength(3);
  });
});
