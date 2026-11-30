// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { PaymentsView } from "@/features/orders/payment-queue";
import type { RefundRow } from "@/features/orders/refunds";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/orders/actions", () => ({ markPaid: vi.fn(), cancelPaymentOrder: vi.fn(), rejectPaymentProof: vi.fn() }));
vi.mock("@/features/orders/payment-review-actions", () => ({ claimPaymentReview: vi.fn(), loadReviewManagers: vi.fn(), reassignPaymentReview: vi.fn() }));
vi.mock("@/features/orders/refund-actions", () => ({ retryRefund: vi.fn(), checkRefundWithXendit: vi.fn(), recordRefundByHand: vi.fn() }));
vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(cleanup);

const NOW = new Date("2026-11-22T00:00:00Z");
const refund: RefundRow = { returnId: 15, number: "RMA-15", orderId: 7, customer: "Maria Santos", amountInCentavos: 120_000,
  method: "gcash", reference: "GC-9981", settledBy: "Mario Cruz", refundedAt: new Date("2026-11-20T03:00:00Z") };

it("records each settled refund on its own tab, opening at once from what the page already loaded", () => {
  render(<PaymentsView rows={[]} now={NOW} refunds={[refund]} canOpenReturns />);
  const tab = screen.getByRole("tab", { name: "Refunds 1" });
  fireEvent.click(tab);
  expect(tab.getAttribute("aria-selected")).toBe("true");
  const row = within(screen.getByRole("table", { name: "Refunds" })).getAllByRole("row")[1];
  for (const text of ["Maria Santos", "₱1,200.00", "GCash", "GC-9981", "Mario Cruz"]) expect(within(row).getByText(text)).toBeTruthy();
  expect(within(row).getByRole("link", { name: "RMA-15" }).getAttribute("href")).toBe("/returns/15");
  expect(within(row).getByRole("link", { name: "#7" }).getAttribute("href")).toBe("/orders/7");
  // Read-only: the only buttons naming a refund are the column sort headings.
  expect(
    screen.queryAllByRole("button", { name: /refund/i }).filter((b) => !/^Sort by |, sorted /.test(b.getAttribute("aria-label") ?? "")),
  ).toHaveLength(0);
});

it("names the Return without a link for Staff who cannot open Returns, and says when there are none or they could not be read", () => {
  const { unmount } = render(<PaymentsView rows={[]} now={NOW} refunds={[refund]} />);
  fireEvent.click(screen.getByRole("tab", { name: "Refunds 1" }));
  expect(screen.getByText("RMA-15").closest("a")).toBeNull();
  // Without the Returns page, the row opens the Order instead.
  expect(screen.getByRole("link", { name: "#7" }).className).toContain("after:inset-0");
  unmount();
  const empty = render(<PaymentsView rows={[]} now={NOW} refunds={[]} />);
  fireEvent.click(screen.getByRole("tab", { name: "Refunds 0" }));
  expect(screen.getByText("No refunds in this period.")).toBeTruthy();
  empty.unmount();
  render(<PaymentsView rows={[]} now={NOW} refunds={null} />);
  fireEvent.click(screen.getByRole("tab", { name: "Refunds –" }));
  expect(screen.getByText("Refunds could not be loaded. Reload to try again.")).toBeTruthy();
});

it("lists a cancelled Order's refund with its status, and gives a Manager Check, Retry and Record sent by hand", () => {
  const cancelled: RefundRow = { refundId: "ref_a", source: "cancellation", status: "pending", failureReason: null, returnId: null, number: "Order #9 cancelled", orderId: 9,
    customer: "Jo Cruz", amountInCentavos: 35_500, method: "gcash", reference: "rfd_1", settledBy: "Mario Cruz", refundedAt: new Date("2026-11-21T03:00:00Z") };
  const failed: RefundRow = { ...cancelled, refundId: "ref_b", status: "failed", failureReason: "INSUFFICIENT_BALANCE", number: "Order #10 cancelled", orderId: 10 };
  render(<PaymentsView rows={[]} now={NOW} refunds={[cancelled, failed]} canManage />);
  fireEvent.click(screen.getByRole("tab", { name: "Refunds 2" }));
  const rows = within(screen.getByRole("table", { name: "Refunds" })).getAllByRole("row").slice(1);
  const pending = rows.find((row) => within(row).queryByText("Order #9 cancelled"))!;
  expect(within(pending).getByText("On its way")).toBeTruthy();
  expect(within(pending).getByRole("button", { name: "Check with Xendit" })).toBeTruthy();
  expect(within(pending).getByRole("link", { name: "#9" }).getAttribute("href")).toBe("/orders/9");
  const refused = rows.find((row) => within(row).queryByText("Order #10 cancelled"))!;
  expect(within(refused).getByText("Failed")).toBeTruthy();
  expect(within(refused).getByText("INSUFFICIENT_BALANCE")).toBeTruthy();
  expect(within(refused).getByRole("button", { name: "Retry" })).toBeTruthy();
  expect(within(refused).getByRole("button", { name: "Record sent by hand" })).toBeTruthy();
});
