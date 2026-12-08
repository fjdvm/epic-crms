// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import Loading from "@/app/(app)/transactions/[id]/loading";
import type { TransactionOrder } from "@/features/orders/transaction-detail";
import type { RefundRow } from "@/features/orders/refunds";
import { CodTransactionView, InvoiceTransactionView, RefundTransactionView, XenditTransactionView } from "@/features/orders/transaction-detail-view";
import { parseTransactionKey, transactionHref } from "@/features/orders/transaction-key";
import type { XenditTransactionDetail } from "@/lib/storefront";

vi.mock("next/navigation", () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/features/orders/refund-actions", () => ({ retryRefund: vi.fn(), checkRefundWithXendit: vi.fn(), recordRefundByHand: vi.fn() }));
afterEach(cleanup);

const transaction: XenditTransactionDetail = {
  id: "txn_2627632f", type: "PAYMENT", status: "SUCCESS", amountInCentavos: 35500, channelCode: "GCASH", channelCategory: "EWALLET",
  referenceId: "order-5074", createdAt: new Date("2026-11-30T08:17:00Z"), productId: "ewc_907f13e2", accountIdentifier: null, netAmountInCentavos: 34435,
  settlementStatus: "PENDING", estimatedSettlementAt: new Date("2026-12-02T08:17:00Z"), updatedAt: null,
  fee: { xenditFeeInCentavos: 950, vatInCentavos: 115, withholdingTaxInCentavos: 0, thirdPartyWithholdingTaxInCentavos: 0, status: "COMPLETED" },
  paymentRequestId: "pr-386d6ab5", captureId: "cptr-06a881ef", paymentLinkId: "6b0d312de192", reusablePaymentLinkId: null,
};
const order: TransactionOrder = {
  id: 5074, customerName: "Ana Santos", status: "dispatched", paymentMethod: "gcash", fulfillmentMethod: "delivery", createdAt: new Date("2026-11-30T08:16:00Z"),
  lines: [
    { id: 1, product: "Ube Halaya Smooth", size: "500 g", quantity: 2, price: 10000 },
    { id: 2, product: "Ube Jam with Tidbits", size: "250 g", quantity: 1, price: 10000 },
  ],
  subtotal: 30000, deliveryFee: 5500, total: 35500, cod: null, codToCollect: false,
};
const field = (label: string) => document.querySelector(`[data-field="${label}"] dd`)?.textContent;

it("shows a Xendit transaction like Xendit's own screen, with the Order it pays", () => {
  render(<XenditTransactionView transaction={transaction} testMode order={order}
    payment={{ paymentId: "py-1", status: "SUCCEEDED", description: "Bren Raphael's Order #5074", receiptId: "4ce991fc", issuerName: "GCASH", payerAccountLast4: "4567" }} />);

  const header = screen.getByRole("region", { name: "Transaction" });
  expect(within(header).getByText("₱355.00")).toBeTruthy();
  expect(within(header).getByText("Successful")).toBeTruthy();
  expect(within(header).getByText("Test mode")).toBeTruthy();
  expect(field("Type")).toBe("Online payment");
  expect(field("Channel category")).toBe("E-Wallet");
  expect(field("Channel")).toBe("GCash (GCASH)");
  expect(field("Reference ID")).toBe("order-5074");
  expect(screen.getByRole("link", { name: "Order #5074" }).getAttribute("href")).toBe("/orders/5074");
  expect(field("Customer")).toBe("Ana Santos");
  expect(field("Capture ID")).toBe("cptr-06a881ef");
  expect(field("Settlement status")).toBe("Pending");
  expect(field("Estimated settlement date (GMT+8)")).toBe("Dec 2, 2026, 04:17 PM");
  expect(field("Updated (GMT+8)")).toBe("–");
  expect(screen.getByRole("button", { name: "Copy transaction id" })).toBeTruthy();

  expect(screen.getByRole("region", { name: "E-Wallet" })).toBeTruthy();
  expect(field("Payer account")).toBe("•••• 4567");
  expect(field("Partner receipt ID")).toBe("4ce991fc");

  expect(field("Xendit fee")).toBe("−₱9.50");
  expect(field("VAT")).toBe("−₱1.15");
  expect(field("Net amount")).toBe("₱344.35");
  expect(field("Delivery fee")).toBe("₱55.00");
});

it("still shows a payment whose Order is gone, and a top-up with no Order", () => {
  render(<XenditTransactionView transaction={{ ...transaction, paymentRequestId: null, fee: null, netAmountInCentavos: null }} payment={null} testMode={false} order={null} />);
  expect(field("Order")).toBe("Order #5074 (no longer in CREOMS)");
  expect(screen.queryByRole("link", { name: /Order #/ })).toBeNull();
  expect(field("Net amount")).toBe("–");
  expect(screen.getByRole("region", { name: "E-Wallet" })).toBeTruthy();
  cleanup();

  render(<XenditTransactionView transaction={{ ...transaction, type: "TOPUP", referenceId: "topupactivity-f47", channelCode: null, channelCategory: null }} payment={null} testMode={false} order={null} />);
  expect(field("Type")).toBe("Top up");
  expect(field("Order")).toBe("–");
  expect(screen.getByRole("region", { name: "Payment details" })).toBeTruthy();
});

it("shows Cash on Delivery collected on delivery from the Order's own record", () => {
  const cod = { ...order, id: 4001, paymentMethod: "cash-on-delivery", status: "delivered", cod: { amount: 35500, at: new Date("2026-11-30T03:00:00Z"), byName: "Rico Rider" } };
  render(<CodTransactionView order={cod} />);
  expect(field("Type")).toBe("Cash on delivery");
  expect(field("Reference ID")).toBe("order-4001");
  expect(field("Collected by")).toBe("Rico Rider");
  expect(field("Cash collected")).toBe("₱355.00");
  expect(screen.getByRole("link", { name: "Order #4001" }).getAttribute("href")).toBe("/orders/4001");
});

it("addresses every kind of ledger line, and refuses anything else", () => {
  expect(parseTransactionKey("txn_2627632f-0eae")).toEqual({ kind: "xendit", id: "txn_2627632f-0eae" });
  expect(parseTransactionKey("cod-4001")).toEqual({ kind: "cod", orderId: 4001, pending: false });
  expect(parseTransactionKey("cod-to-collect-4001")).toEqual({ kind: "cod", orderId: 4001, pending: true });
  expect(parseTransactionKey("refund-3f2a9c1e-77b0-4c1d-9a51-0d2f6e4b8a10")).toEqual({ kind: "refund", refundId: "3f2a9c1e-77b0-4c1d-9a51-0d2f6e4b8a10" });
  expect(parseTransactionKey("refund-return-15")).toEqual({ kind: "refund-return", returnId: 15 });
  expect(parseTransactionKey("refund-../x")).toBeNull();
  expect(parseTransactionKey("cod-to-collect-x")).toEqual({ kind: "xendit", id: "cod-to-collect-x" });
  expect(parseTransactionKey("invoice-6b1767c462a3e48eb8e63fb0")).toEqual({ kind: "invoice", invoiceId: "6b1767c462a3e48eb8e63fb0" });
  expect(parseTransactionKey("invoice-../x")).toBeNull();
  expect(parseTransactionKey("../balance")).toBeNull();
  expect(parseTransactionKey("")).toBeNull();
  expect(transactionHref("cod-4001")).toBe("/transactions/cod-4001");
});

it("shows the page's chrome and a skeleton at once while the transaction loads", () => {
  render(<Loading />);
  expect(screen.getByRole("status", { name: "Loading transaction" })).toBeTruthy();
  expect(screen.getByRole("status").innerHTML).not.toContain("max-w-[1100px]");
  expect(screen.getByRole("heading", { name: "Transaction" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Back to Transactions" }).getAttribute("href")).toBe("/transactions");
  expect(screen.getByRole("heading", { name: "Order summary" })).toBeTruthy();
});

it("uses the full width: the transaction on the left, the Order summary, payment details and breakdown stacked on the right", () => {
  const { container } = render(<XenditTransactionView transaction={transaction} testMode={false} order={order} payment={null} />);
  const grid = container.firstElementChild!;
  expect(grid.className).toContain("grid-cols-");
  expect(grid.children[0].getAttribute("aria-label")).toBe("Transaction");
  expect([...grid.children[1].querySelectorAll("section")].map((s) => s.getAttribute("aria-label"))).toEqual(["Order summary", "E-Wallet", "Transaction breakdown"]);
});

it("opens an online payment from the shop's own records, with its invoice and the Xendit line once synced", () => {
  const invoice = { invoiceId: "6b1767c462a3e48eb8e63fb0", orderId: 5074, paidAt: new Date("2026-12-08T02:13:00Z"), amount: 35500, channel: "GCASH" };
  render(<InvoiceTransactionView invoice={invoice} order={order} xenditLineId={null} />);
  const header = screen.getByRole("region", { name: "Transaction" });
  expect(within(header).getByText("₱355.00")).toBeTruthy();
  expect(within(header).getByText("Successful")).toBeTruthy();
  expect(field("Type")).toBe("Online payment");
  expect(field("Channel")).toBe("GCash (GCASH)");
  expect(field("Reference ID")).toBe("order-5074");
  expect(field("Xendit invoice ID")).toContain("6b1767c462a3e48eb8e63fb0");
  expect(screen.getByRole("link", { name: "Order #5074" }).getAttribute("href")).toBe("/orders/5074");
  expect(field("Xendit transaction")).toContain("after a Sync with Xendit");
  cleanup();
  render(<InvoiceTransactionView invoice={invoice} order={order} xenditLineId="txn_2627632f" />);
  expect(screen.getByRole("link", { name: "txn_2627632f" }).getAttribute("href")).toBe("/transactions/txn_2627632f");
});

it("sums up the Order behind a transaction, with a link to the Order", () => {
  render(<XenditTransactionView transaction={transaction} testMode={false} order={order} payment={null} />);
  const summary = screen.getByRole("region", { name: "Order summary" });
  expect(within(summary).getByRole("link", { name: "View order" }).getAttribute("href")).toBe("/orders/5074");
  expect(within(summary).getByText("Order #5074")).toBeTruthy();
  expect(within(summary).getByText("Ana Santos")).toBeTruthy();
  const items = within(summary).getAllByRole("listitem").map((li) => li.textContent);
  expect(items).toEqual(["Ube Halaya Smooth · 500 g × 2₱200.00", "Ube Jam with Tidbits · 250 g × 1₱100.00"]);
  expect(within(summary).getByText("₱300.00")).toBeTruthy();
  expect(within(summary).getByText("₱55.00")).toBeTruthy();
  expect(within(summary).getByText("₱355.00")).toBeTruthy();
});

it("has no Order summary for a line with no Order", () => {
  render(<XenditTransactionView transaction={{ ...transaction, type: "TOPUP", referenceId: "topupactivity-f47" }} payment={null} testMode={false} order={null} />);
  expect(screen.queryByRole("region", { name: "Order summary" })).toBeNull();
});

it("shows Cash on Delivery still out with the courier as Pending, for the Order's total", () => {
  render(<CodTransactionView order={{ ...order, id: 4002, paymentMethod: "cash-on-delivery", status: "dispatched", codToCollect: true }} />);
  const header = screen.getByRole("region", { name: "Transaction" });
  expect(within(header).getByText("Pending")).toBeTruthy();
  expect(within(header).getByText("₱355.00")).toBeTruthy();
  expect(field("Collected by")).toBe("Not yet collected");
  expect(field("Cash to collect")).toBe("₱355.00");
  expect(screen.getByRole("link", { name: "View order" }).getAttribute("href")).toBe("/orders/4002");
});

describe("a refund Xendit has no line for yet", () => {
  const refund: RefundRow = {
    refundId: "3f2a9c1e", source: "return", status: "waiting-destination", rail: "xendit-payout", failureReason: null, returnId: 15,
    number: "RMA-15", orderId: 5074, customer: "Ana Santos", amountInCentavos: 20000, method: "bank-transfer", reference: null,
    settledBy: "Mara Manager", refundedAt: new Date("2026-12-01T02:00:00Z"), createdAt: new Date("2026-12-01T02:00:00Z"),
  };

  it("opens with where it stands, what it is for, and the Order", () => {
    render(<RefundTransactionView refund={refund} order={order} canOpenReturns canManage={false} />);
    const header = screen.getByRole("region", { name: "Transaction" });
    expect(within(header).getByText("₱200.00")).toBeTruthy();
    expect(within(header).getByText("Waiting for the Customer's account")).toBeTruthy();
    expect(field("Type")).toBe("Refund");
    expect(screen.getByRole("link", { name: "RMA-15" }).getAttribute("href")).toBe("/refund-requests/15");
    expect(field("Approved by")).toBe("Mara Manager");
    expect(screen.getByRole("link", { name: "View order" }).getAttribute("href")).toBe("/orders/5074");
    expect(screen.queryByRole("region", { name: "Refund actions" })).toBeNull();
  });

  it("links the Order instead of the Return for someone without Returns, and gives a Manager the refund's actions", () => {
    render(<RefundTransactionView refund={{ ...refund, status: "failed", rail: "xendit-refund", failureReason: "Balance too low" }} order={order} canOpenReturns={false} canManage />);
    expect(screen.getByRole("link", { name: "RMA-15" }).getAttribute("href")).toBe("/orders/5074");
    expect(field("Why it failed")).toBe("Balance too low");
    expect(screen.getByRole("region", { name: "Refund actions" })).toBeTruthy();
  });

  it("shows an older refund recorded on its Return, sent by hand", () => {
    render(<RefundTransactionView refund={{ ...refund, refundId: null, source: undefined, status: undefined, rail: undefined, createdAt: undefined }} order={null} canOpenReturns canManage />);
    expect(screen.getByRole("region", { name: "Transaction" }).textContent).toContain("Sent by hand");
    expect(screen.queryByRole("region", { name: "Order summary" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Refund actions" })).toBeNull();
  });
});
