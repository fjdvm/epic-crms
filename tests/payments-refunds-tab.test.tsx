// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { TransactionsView } from "@/features/orders/payment-queue";
import { buildLedger, type LedgerView } from "@/features/orders/transactions-ledger";
import type { RefundRow } from "@/features/orders/refunds";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/orders/actions", () => ({ markPaid: vi.fn(), cancelPaymentOrder: vi.fn(), rejectPaymentProof: vi.fn() }));
vi.mock("@/features/orders/payment-review-actions", () => ({ claimPaymentReview: vi.fn(), loadReviewManagers: vi.fn(), reassignPaymentReview: vi.fn() }));
const payRefundToAccount = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock("@/features/orders/refund-actions", () => ({ retryRefund: vi.fn(), checkRefundWithXendit: vi.fn(), recordRefundByHand: vi.fn(), payRefundToAccount }));
vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(cleanup);

const refund: RefundRow = { returnId: 15, number: "RMA-15", orderId: 7, customer: "Maria Santos", amountInCentavos: 120_000,
  method: "gcash", reference: "GC-9981", settledBy: "Mario Cruz", refundedAt: new Date("2026-11-20T03:00:00Z") };

const XENDIT = { truncated: false, balanceInCentavos: 0, testMode: true, syncedAt: new Date("2026-11-30T08:00:00Z"), syncedByName: "Mario Cruz", linesSyncedAt: new Date("2026-11-30T08:00:00Z") };
const ledger = (refunds: RefundRow[] | null, transactions: Parameters<typeof buildLedger>[0] = null): LedgerView => ({
  entries: buildLedger(transactions, [], refunds), period: "30-days", xendit: transactions && XENDIT, xenditStale: false, canSync: false, codRead: true,
});
const refundRows = () => [...document.querySelectorAll("[data-ledger-row]")] as HTMLElement[];

it("lists every refund on the Refund tab, opening at once from what the page already loaded", () => {
  render(<TransactionsView ledger={ledger([refund])} canOpenReturns />);
  const tab = screen.getByRole("tab", { name: "Refund 1" });
  fireEvent.click(tab);
  expect(tab.getAttribute("aria-selected")).toBe("true");
  const [row] = refundRows();
  for (const text of ["Maria Santos", "₱1,200.00", "GCash", "GC-9981", "Mario Cruz", "Sent by hand"]) expect(within(row).getByText(text)).toBeTruthy();
  expect(within(row).getByRole("link", { name: "RMA-15" }).getAttribute("href")).toBe("/refund-requests/15");
  // Read-only for Staff: the only buttons naming a refund are the column sort headings.
  expect(
    screen.queryAllByRole("button", { name: /refund/i }).filter((b) => !/^Sort by |, sorted /.test(b.getAttribute("aria-label") ?? "")),
  ).toHaveLength(0);
});

it("links the Order instead for Staff who cannot open Returns, and says when there are none or they could not be read", () => {
  const { unmount } = render(<TransactionsView ledger={ledger([refund])} />);
  fireEvent.click(screen.getByRole("tab", { name: "Refund 1" }));
  expect(screen.getByRole("link", { name: "RMA-15" }).getAttribute("href")).toBe("/orders/7");
  // The row itself opens the refund's own transaction page, whoever looks.
  expect(screen.getByRole("link", { name: "GC-9981" }).getAttribute("href")).toBe("/transactions/refund-return-15");
  unmount();
  const empty = render(<TransactionsView ledger={ledger([])} />);
  fireEvent.click(screen.getByRole("tab", { name: "Refund 0" }));
  expect(screen.getByText("No refunds in this period.")).toBeTruthy();
  empty.unmount();
  render(<TransactionsView ledger={ledger(null)} refundsRead={false} />);
  fireEvent.click(screen.getByRole("tab", { name: "Refund 0" }));
  expect(screen.getByText("Refunds could not be loaded. Reload to try again.")).toBeTruthy();
});

it("joins Xendit's refund and payout lines to their refund, so a bank refund paid out counts as a refund", () => {
  const bank: RefundRow = { refundId: "ref_bank", source: "return", status: "succeeded", failureReason: null, returnId: 16, number: "RMA-16", orderId: 8,
    customer: "Ana Reyes", amountInCentavos: 50_000, method: "bank-transfer", reference: "disb_1", settledBy: "Mario Cruz", refundedAt: new Date("2026-11-21T03:00:00Z") };
  const transactions = [
    { id: "txn_p", type: "DISBURSEMENT", status: "SUCCESSFUL", amountInCentavos: 50_000, channelCode: "PH_BPI", channelCategory: "BANK", referenceId: "ref_bank", createdAt: new Date("2026-11-21T03:05:00Z") },
    { id: "txn_q", type: "DISBURSEMENT", status: "SUCCESSFUL", amountInCentavos: 9_900, channelCode: "PH_BDO", channelCategory: "BANK", referenceId: "wd-1", createdAt: new Date("2026-11-21T02:00:00Z") },
  ];
  render(<TransactionsView ledger={ledger([bank], transactions)} canOpenReturns />);
  expect(screen.getByRole("tab", { name: "Refund 1" })).toBeTruthy();
  expect(screen.getByRole("tab", { name: "Payout 1" })).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "Refund 1" }));
  const [row] = refundRows();
  expect(row.textContent).toMatch(/Sent.*₱500\.00.*RMA-16.*Ana Reyes.*BPI.*Mario Cruz/);
  expect(row.querySelector("img")?.getAttribute("src")).toBe("/assets/payment-methods/bpi.png");
  // The Xendit line opens its transaction page; the Return is one click away.
  expect(within(row).getByRole("link", { name: "ref_bank" }).getAttribute("href")).toBe("/transactions/txn_p");
  expect(within(row).getByRole("link", { name: "RMA-16" }).getAttribute("href")).toBe("/refund-requests/16");
});

it("lists a cancelled Order's refund with its status, and gives a Manager Check and Retry on an older Xendit refund, and Refunded… on a refused one", () => {
  const cancelled: RefundRow = { refundId: "ref_a", source: "cancellation", status: "pending", failureReason: null, returnId: null, number: "Order #9 cancelled", orderId: 9,
    customer: "Jo Cruz", amountInCentavos: 35_500, method: "gcash", reference: "rfd_1", settledBy: "Mario Cruz", refundedAt: new Date("2026-11-21T03:00:00Z") };
  const failed: RefundRow = { ...cancelled, refundId: "ref_b", status: "failed", failureReason: "INSUFFICIENT_BALANCE", number: "Order #10 cancelled", orderId: 10 };
  render(<TransactionsView ledger={ledger([cancelled, failed])} canManage />);
  fireEvent.click(screen.getByRole("tab", { name: "Refund 2" }));
  const rows = refundRows();
  const pending = rows.find((row) => within(row).queryByText("Order #9 cancelled"))!;
  expect(within(pending).getByText("Pending")).toBeTruthy();
  expect(within(pending).getByRole("button", { name: "Check with Xendit" })).toBeTruthy();
  expect(within(pending).getByRole("link", { name: "Order #9 cancelled" }).getAttribute("href")).toBe("/orders/9");
  const refused = rows.find((row) => within(row).queryByText("Order #10 cancelled"))!;
  expect(within(refused).getByText("Failed")).toBeTruthy();
  expect(within(refused).getByText("INSUFFICIENT_BALANCE")).toBeTruthy();
  expect(within(refused).getByRole("button", { name: "Retry" })).toBeTruthy();
  expect(within(refused).getByRole("button", { name: "Refunded…" })).toBeTruthy();
});

it("a pending refund sent by hand offers only Refunded…, never Check with Xendit (2026-12-13)", () => {
  const manual: RefundRow = { refundId: "ref_m", source: "cancellation", rail: "manual", status: "pending", failureReason: null, returnId: null, number: "Order #11 cancelled", orderId: 11,
    customer: "Jo Cruz", amountInCentavos: 35_500, method: "gcash", reference: null, settledBy: null, refundedAt: new Date("2026-12-13T03:00:00Z") };
  render(<TransactionsView ledger={ledger([manual])} canManage />);
  fireEvent.click(screen.getByRole("tab", { name: "Refund 1" }));
  const row = refundRows()[0];
  expect(within(row).getByRole("button", { name: "Refunded…" })).toBeTruthy();
  expect(within(row).queryByRole("button", { name: "Check with Xendit" })).toBeNull();
});

it("offers Pay to an account instead only on a failed GCash or Maya refund, and waits for the server (epic-crms#914)", async () => {
  const base: RefundRow = { refundId: "ref_b", source: "cancellation", status: "failed", failureReason: "ACCOUNT_ACCESS_BLOCKED", returnId: null, number: "Order #10 cancelled",
    orderId: 10, customer: "Jo Cruz", amountInCentavos: 35_500, method: "gcash", reference: "rfd_1", settledBy: "Mario Cruz", refundedAt: new Date("2026-11-21T03:00:00Z") };
  const wallet: RefundRow = { ...base, rail: "xendit-refund" };
  const payout: RefundRow = { ...base, refundId: "ref_c", rail: "xendit-payout", number: "Order #11 cancelled", orderId: 11 };
  render(<TransactionsView ledger={ledger([wallet, payout])} initialTab="refund" canManage />);
  const rows = refundRows();
  const refused = rows.find((row) => within(row).queryByText("Order #10 cancelled"))!;
  const paidOut = rows.find((row) => within(row).queryByText("Order #11 cancelled"))!;
  expect(within(paidOut).queryByRole("button", { name: "Pay to an account instead" })).toBeNull();
  fireEvent.click(within(refused).getByRole("button", { name: "Pay to an account instead" }));
  fireEvent.click(await screen.findByRole("button", { name: "Email the Customer" }));
  await vi.waitFor(() => expect(payRefundToAccount).toHaveBeenCalledWith("ref_b"));
});

it("shows Staff the same rows without the Manager's refund buttons", () => {
  const failed: RefundRow = { refundId: "ref_b", source: "cancellation", status: "failed", failureReason: "INSUFFICIENT_BALANCE", returnId: null, number: "Order #10 cancelled",
    orderId: 10, customer: "Jo Cruz", amountInCentavos: 35_500, method: "gcash", reference: "rfd_1", settledBy: "Mario Cruz", refundedAt: new Date("2026-11-21T03:00:00Z") };
  render(<TransactionsView ledger={ledger([failed])} initialTab="refund" />);
  expect(screen.getByText("Failed")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
});
