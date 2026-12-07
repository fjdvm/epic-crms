// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import Loading from "@/app/(app)/transactions/loading";
import { TransactionsView } from "@/features/orders/payment-queue";
import { buildLedger, type LedgerView } from "@/features/orders/transactions-ledger";
import { chooseFilter, dropdownButton } from "./filter-menu-helper";

// Cash on Delivery is hidden in CREOMS (2026-12-06); these tests cover its kept code, switched on.
vi.mock("@/features/orders/payment-methods", async (original) => ({
  ...(await original<typeof import("@/features/orders/payment-methods")>()),
  COD_ENABLED: true, isHiddenPayment: () => false, shownOrdersSql: () => "true",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/orders/refund-actions", () => ({ retryRefund: vi.fn(), checkRefundWithXendit: vi.fn(), recordRefundByHand: vi.fn() }));
vi.mock("@/features/files/client", () => ({ uploadFile: vi.fn() }));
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

it("opens on All: Xendit's lines and COD in one list, with the money cards for the period", () => {
  render(<TransactionsView ledger={view()} />);
  expect(screen.getByRole("tab", { name: "All 5" }).getAttribute("aria-selected")).toBe("true");

  expect(within(card(/^Top up · 7 days$/)).getByText("₱1,000,000")).toBeTruthy();
  expect(within(card(/^Top up · 7 days$/)).getByText("1 top-up")).toBeTruthy();
  expect(within(card(/^COD payments · 7 days$/)).getByText("₱520")).toBeTruthy();
  expect(within(card(/^Online payments · 7 days$/)).getByText("₱709")).toBeTruthy();
  expect(within(card(/^Online payments · 7 days$/)).getByText("2 payments through Xendit")).toBeTruthy();
  expect(within(card(/^Balance$/)).getByText("₱1,000,709.00")).toBeTruthy();
  expect(within(card(/^Balance$/)).getByText("Xendit cash balance, now · test mode")).toBeTruthy();

  const rows = document.querySelectorAll("[data-ledger-row]");
  // Newest first by default, whatever the status.
  expect([...rows].map((r) => r.textContent)).toEqual([
    expect.stringMatching(/Successful.*₱355\.00.*Online payment.*GCash.*order-5074/),
    expect.stringMatching(/Successful.*₱354\.00.*Online payment.*GCash.*order-5073/),
    expect.stringMatching(/Successful.*₱1,000,000\.00.*Top up.*topupactivity-f47/),
    expect.stringMatching(/Successful.*₱520\.00.*Cash on delivery.*Cash on delivery.*order-4001/),
    expect.stringMatching(/Failed.*₱999\.00.*Online payment.*order-5070/),
  ]);
  expect(screen.getByRole("button", { name: "Sort: Newest" })).toBeTruthy();
  // Every line opens its own transaction page, top-ups and COD included.
  expect(screen.getByRole("link", { name: "order-5074" }).getAttribute("href")).toBe("/transactions/txn_1");
  expect(screen.getByRole("link", { name: "topupactivity-f47" }).getAttribute("href")).toBe("/transactions/txn_3");
  expect(screen.getByRole("link", { name: "order-4001" }).getAttribute("href")).toBe("/transactions/cod-4001");
});

it("searches by reference, and each tab holds its own kind of line", () => {
  render(<TransactionsView ledger={view()} />);
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "order-4001" } });
  expect(document.querySelectorAll("[data-ledger-row]")).toHaveLength(1);
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["All 5", "Payment 4", "Payout 0", "Refund 0", "Others 1"]);
  fireEvent.click(screen.getByRole("tab", { name: "Others 1" }));
  expect([...document.querySelectorAll("[data-ledger-row]")].map((r) => r.textContent)).toEqual([expect.stringMatching(/Top up.*Xendit.*topupactivity-f47/)]);
  fireEvent.click(screen.getByRole("tab", { name: "Payout 0" }));
  expect(screen.getByText("No payouts in this period.")).toBeTruthy();
});

it("shows each payment method with its own logo, and Cash on delivery with a cash icon", () => {
  render(<TransactionsView ledger={view()} initialTab="payment" />);
  const rows = [...document.querySelectorAll("[data-ledger-row]")];
  expect(rows[0].querySelector("img[data-logo]")?.getAttribute("src")).toBe("/assets/payment-methods/gcash.png");
  expect(rows[0].querySelector("img")?.getAttribute("alt")).toBe("");
  const codRow = rows.find((r) => r.textContent?.includes("order-4001"))!;
  expect(codRow.querySelector("img")).toBeNull();
  expect(codRow.textContent).toContain("Cash on delivery");
});

it("filters payments by method and by Pending, with COD still to collect as Pending", async () => {
  const toCollect = [{ orderId: 4002, createdAt: new Date("2026-11-30T01:00:00Z"), amount: 30_000 }];
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  render(<TransactionsView ledger={view({ entries: buildLedger(xendit, cod, null, toCollect) })} initialTab="payment" />);
  expect(document.querySelectorAll("[data-ledger-row]")).toHaveLength(5);
  const filters = screen.getByRole("search", { name: "Search and filter transactions" });
  expect(within(filters).getByRole("button", { name: "Method: All" })).toBeTruthy();
  chooseFilter("Status", "Pending");
  expect([...document.querySelectorAll("[data-ledger-row]")].map((r) => r.textContent)).toEqual([expect.stringMatching(/Pending.*₱300\.00.*Cash on delivery.*order-4002/)]);
  expect(dropdownButton("Status", "Pending")).toBeTruthy();
});

it("says Xendit's list could not be read and still lists COD and the shop's recorded payments", () => {
  const invoices = [{ invoiceId: "inv_5646", orderId: 5646, paidAt: new Date("2026-11-30T08:28:00Z"), amount: 35_300, channel: "GCASH" }];
  render(<TransactionsView ledger={view({ entries: buildLedger(null, cod, null, [], invoices), xendit: null })} />);
  expect(screen.getByRole("alert").textContent).toContain("Xendit's transaction list could not be read just now");
  expect(screen.getByRole("alert").textContent).toContain("shop's own records");
  expect(within(card(/^Balance$/)).getByText("—")).toBeTruthy();
  expect(within(card(/^Online payments/)).getByText("₱353")).toBeTruthy();
  expect(within(card(/^Online payments/)).getByText("1 payment from the shop's records")).toBeTruthy();
  expect(within(card(/^COD payments/)).getByText("₱520")).toBeTruthy();
  const rows = [...document.querySelectorAll("[data-ledger-row]")];
  expect(rows).toHaveLength(2);
  expect(rows[0].textContent).toMatch(/Successful.*₱353\.00.*Online payment.*GCash.*order-5646/);
  // A recorded payment has no Xendit transaction to open, so it opens its Order.
  expect(within(rows[0] as HTMLElement).getByRole("link", { name: "order-5646" }).getAttribute("href")).toBe("/orders/5646");
});

it("shows the money cards and the All transactions tab at once while the page loads", () => {
  render(<Loading />);
  const status = screen.getByRole("status", { name: "Loading payments" });
  for (const label of ["Top up", "COD payments", "Online payments", "Balance", "All", "Payment", "Payout", "Refund", "Others"]) expect(status.textContent).toContain(label);
});
