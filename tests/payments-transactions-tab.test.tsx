// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import Loading from "@/app/(app)/payments/loading";
import { PaymentsView } from "@/features/orders/payment-queue";
import { buildLedger, type LedgerView } from "@/features/orders/transactions-ledger";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/orders/actions", () => ({ markPaid: vi.fn(), cancelPaymentOrder: vi.fn(), rejectPaymentProof: vi.fn() }));
vi.mock("@/features/orders/payment-review-actions", () => ({ claimPaymentReview: vi.fn(), loadReviewManagers: vi.fn(), reassignPaymentReview: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(cleanup);

const NOW = new Date("2026-11-30T09:00:00Z");
const txn = (id: string, type: string, pesos: number, reference: string, at: string, status = "SUCCESSFUL") => ({
  id, type, status, amountInCentavos: pesos * 100, channelCode: type === "PAYMENT" ? "PH_GCASH" : null, channelCategory: null, referenceId: reference, createdAt: new Date(at),
});
const xendit = {
  transactions: [
    txn("txn_1", "PAYMENT", 355, "order-5074", "2026-11-30T08:17:55Z"),
    txn("txn_2", "PAYMENT", 354, "order-5073", "2026-11-30T07:22:40Z"),
    txn("txn_3", "TOPUP", 1_000_000, "topupactivity-f47", "2026-11-29T14:16:09Z"),
    txn("txn_4", "PAYMENT", 999, "order-5070", "2026-11-28T01:00:00Z", "FAILED"),
  ],
  truncated: false, balanceInCentavos: 100_070_900, testMode: true,
};
const cod = [{ orderId: 4001, collectedAt: new Date("2026-11-29T03:00:00Z"), amount: 52_000 }];
const view = (overrides: Partial<LedgerView> = {}): LedgerView => ({
  entries: buildLedger(xendit, cod), period: "7-days", xendit: { balanceInCentavos: 100_070_900, testMode: true, truncated: false }, codRead: true, ...overrides,
});
const card = (label: RegExp) => screen.getByText(label).parentElement!;

it("opens on All transactions: Xendit's lines and COD in one list, with the money cards for the period", () => {
  render(<PaymentsView rows={[]} now={NOW} ledger={view()} />);
  expect(screen.getByRole("tab", { name: "All transactions 5" }).getAttribute("aria-selected")).toBe("true");

  expect(within(card(/^Top up · 7 days$/)).getByText("₱1,000,000")).toBeTruthy();
  expect(within(card(/^Top up · 7 days$/)).getByText("1 top-up")).toBeTruthy();
  expect(within(card(/^COD payments · 7 days$/)).getByText("₱520")).toBeTruthy();
  expect(within(card(/^Online payments · 7 days$/)).getByText("₱709")).toBeTruthy();
  expect(within(card(/^Online payments · 7 days$/)).getByText("2 payments through Xendit")).toBeTruthy();
  expect(within(card(/^Balance$/)).getByText("₱1,000,709.00")).toBeTruthy();
  expect(within(card(/^Balance$/)).getByText("Xendit cash balance, now · test mode")).toBeTruthy();

  const rows = document.querySelectorAll("[data-ledger-row]");
  expect([...rows].map((r) => r.textContent)).toEqual([
    expect.stringMatching(/Successful.*₱355\.00.*Online payment.*GCash.*order-5074/),
    expect.stringMatching(/Successful.*₱354\.00.*Online payment.*GCash.*order-5073/),
    expect.stringMatching(/Successful.*₱1,000,000\.00.*Top up.*topupactivity-f47/),
    expect.stringMatching(/Successful.*₱520\.00.*Cash on delivery.*Cash on delivery.*order-4001/),
    expect.stringMatching(/Failed.*₱999\.00.*Online payment.*order-5070/),
  ]);
  // Every line opens its own transaction page, top-ups and COD included.
  expect(screen.getByRole("link", { name: "order-5074" }).getAttribute("href")).toBe("/transactions/txn_1");
  expect(screen.getByRole("link", { name: "topupactivity-f47" }).getAttribute("href")).toBe("/transactions/txn_3");
  expect(screen.getByRole("link", { name: "order-4001" }).getAttribute("href")).toBe("/transactions/cod-4001");
});

it("searches by reference, and the work tabs still open beside it", () => {
  render(<PaymentsView rows={[]} now={NOW} ledger={view()} />);
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "order-4001" } });
  expect(document.querySelectorAll("[data-ledger-row]")).toHaveLength(1);
  fireEvent.click(screen.getByRole("tab", { name: /For verification/ }));
  expect(screen.getByText("No GCash Orders are waiting for a payment check.")).toBeTruthy();
});

it("says Xendit could not be reached and still lists COD when the storefront read fails", () => {
  render(<PaymentsView rows={[]} now={NOW} ledger={view({ entries: buildLedger(null, cod), xendit: null })} />);
  expect(screen.getByRole("alert").textContent).toContain("Xendit could not be reached");
  expect(within(card(/^Balance$/)).getByText("—")).toBeTruthy();
  expect(within(card(/^Online payments/)).getByText("Xendit could not be reached")).toBeTruthy();
  expect(within(card(/^COD payments/)).getByText("₱520")).toBeTruthy();
  expect(document.querySelectorAll("[data-ledger-row]")).toHaveLength(1);
});

it("shows the money cards and the All transactions tab at once while the page loads", () => {
  render(<Loading />);
  const status = screen.getByRole("status", { name: "Loading payments" });
  for (const label of ["Top up", "COD payments", "Online payments", "Balance", "All transactions"]) expect(status.textContent).toContain(label);
});
