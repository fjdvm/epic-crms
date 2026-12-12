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
  entries: buildLedger(xendit.transactions, cod), period: "2026-11-24~2026-11-30", xendit: { balanceInCentavos: 100_070_900, testMode: true, truncated: false, syncedAt: new Date("2026-11-30T08:00:00Z"), syncedByName: "Mario Cruz", linesSyncedAt: new Date("2026-11-30T08:00:00Z") }, xenditStale: false, canSync: true, codRead: true, ...overrides,
});
const card = (label: RegExp) => screen.getByText(label).parentElement!;

it("opens on All: Xendit's lines and COD in one list, with the money cards for the period", () => {
  render(<TransactionsView ledger={view()} />);
  expect(screen.getByRole("tab", { name: "All 5" }).getAttribute("aria-selected")).toBe("true");

  // No Top up card; top-ups stay in the list.
  expect(screen.queryByText(/^Top up · /)).toBeNull();
  expect(within(card(/^COD payments · Nov 24 – Nov 30, 2026$/)).getByText("₱520.00")).toBeTruthy();
  expect(within(card(/^Online payments · Nov 24 – Nov 30, 2026$/)).getByText("₱709.00")).toBeTruthy();
  expect(within(card(/^Online payments · Nov 24 – Nov 30, 2026$/)).getByText("2 payments through Xendit")).toBeTruthy();
  expect(within(card(/^Balance from Payment Gateway$/)).getByText("₱1,000,709.00")).toBeTruthy();
  // Total payments: COD collected plus online payments, successful lines only.
  expect(within(card(/^Total payments · Nov 24 – Nov 30, 2026$/)).getByText("₱1,229.00")).toBeTruthy();
  expect(within(card(/^Total payments · Nov 24 – Nov 30, 2026$/)).getByText("3 payments · COD and online")).toBeTruthy();
  // The cards read Balance from Payment Gateway, Online payments, COD payments, Total payments.
  expect([...document.querySelectorAll("p.text-\\[13px\\].font-medium")].map((p) => p.textContent)).toEqual([
    "Balance from Payment Gateway", "Online payments · Nov 24 – Nov 30, 2026", "COD payments · Nov 24 – Nov 30, 2026", "Total payments · Nov 24 – Nov 30, 2026",
  ]);
  // The balance is the shop's saved copy from the last Sync with Xendit, never a live read.
  expect(within(card(/^Balance from Payment Gateway$/)).getByText(/^As of .*2026.*, synced by Mario Cruz · test mode$/)).toBeTruthy();
  // Synced within a day: no reminder.
  expect(screen.queryByText(/show after a Sync with Xendit/)).toBeNull();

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
  // The search sits above the tabs, as on Customers, so it stays when the tab changes.
  fireEvent.click(screen.getByRole("tab", { name: "Payment 4" }));
  expect((screen.getByLabelText("Search transactions") as HTMLInputElement).value).toBe("order-4001");
  expect(document.querySelectorAll("[data-ledger-row]")).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "" } });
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
  render(<TransactionsView ledger={view({ entries: buildLedger(xendit.transactions, cod, null, toCollect) })} initialTab="payment" />);
  expect(document.querySelectorAll("[data-ledger-row]")).toHaveLength(5);
  const filters = screen.getByRole("search", { name: "Search and filter transactions" });
  expect(within(filters).getByRole("button", { name: "Filter: All" })).toBeTruthy();
  expect(dropdownButton("Method", "All")).toBeTruthy();
  chooseFilter("Status", "Pending");
  expect([...document.querySelectorAll("[data-ledger-row]")].map((r) => r.textContent)).toEqual([expect.stringMatching(/Pending.*₱300\.00.*Cash on delivery.*order-4002/)]);
  expect(dropdownButton("Status", "Pending")).toBeTruthy();
  // Pending COD opens its own transaction page too, not the Order.
  expect(screen.getByRole("link", { name: "order-4002" }).getAttribute("href")).toBe("/transactions/cod-to-collect-4002");
});

it("before any sync, lists COD and the shop's recorded payments and says top-ups and payouts need a Sync with Xendit", () => {
  const invoices = [{ invoiceId: "inv_5646", orderId: 5646, paidAt: new Date("2026-11-30T08:28:00Z"), amount: 35_300, channel: "GCASH" }];
  render(<TransactionsView ledger={view({ entries: buildLedger(null, cod, null, [], invoices), xendit: null, xenditStale: true })} />);
  const note = screen.getByRole("note");
  expect(note.textContent).toContain("shop's own records");
  expect(note.textContent).toContain("Top-ups and payouts made outside CREOMS show after a Sync with Xendit.");
  expect(note.textContent).toContain("Not synced yet.");
  // Without a sync or the shop's movements, there is no figure to show.
  expect(within(card(/^Balance from Payment Gateway$/)).getByText("—")).toBeTruthy();
  expect(within(card(/^Balance from Payment Gateway$/)).getByText("Not synced with Xendit yet")).toBeTruthy();
  // There is no Top up card.
  expect(screen.queryByText(/^Top up · /)).toBeNull();
  expect(within(card(/^Online payments/)).getByText("₱353.00")).toBeTruthy();
  expect(within(card(/^Online payments/)).getByText("1 payment through Xendit")).toBeTruthy();
  expect(within(card(/^COD payments/)).getByText("₱520.00")).toBeTruthy();
  const rows = [...document.querySelectorAll("[data-ledger-row]")];
  expect(rows).toHaveLength(2);
  expect(rows[0].textContent).toMatch(/Successful.*₱353\.00.*Online payment.*GCash.*order-5646/);
  // A recorded payment opens its own transaction page, not its Order.
  expect(within(rows[0] as HTMLElement).getByRole("link", { name: "order-5646" }).getAttribute("href")).toBe("/transactions/invoice-inv_5646");
});

it("before any sync, works the Balance out from the shop's own payments and refunds", () => {
  render(<TransactionsView ledger={view({ entries: buildLedger(null, cod), xendit: null, xenditStale: true, shopMovement: 5_864_100 })} />);
  expect(within(card(/^Balance from Payment Gateway$/)).getByText("₱58,641.00")).toBeTruthy();
  expect(within(card(/^Balance from Payment Gateway$/)).getByText("From the shop's log, before Xendit fees · not synced with Xendit yet")).toBeTruthy();
});

it("after a sync, adds the shop's movements since to Xendit's balance", () => {
  render(<TransactionsView ledger={view({ shopMovement: 35_300 - 10_000 })} />);
  expect(within(card(/^Balance from Payment Gateway$/)).getByText("₱1,000,962.00")).toBeTruthy();
  expect(within(card(/^Balance from Payment Gateway$/)).getByText(/^As of .*, synced by Mario Cruz, plus the shop's log since · test mode$/)).toBeTruthy();
});

it("counts only online payments in the total when COD could not be read", () => {
  render(<TransactionsView ledger={view({ codRead: false })} />);
  expect(within(card(/^Total payments/)).getByText("₱709.00")).toBeTruthy();
  expect(within(card(/^Total payments/)).getByText("2 payments online only · COD could not be read")).toBeTruthy();
});

it("reminds Staff to ask a Manager when the last sync is over a day old", () => {
  render(<TransactionsView ledger={view({ xenditStale: true, canSync: false })} />);
  expect(screen.getByRole("note").textContent).toMatch(/Sync with Xendit \(ask a Manager\)\. Last synced .* by Mario Cruz\./);
});

it("shows the money cards and the All transactions tab at once while the page loads", () => {
  render(<Loading />);
  const status = screen.getByRole("status", { name: "Loading payments" });
  expect(status.textContent).not.toContain("Top up");
  for (const label of ["Balance from Payment Gateway", "Online payments", "COD payments", "Total payments", "All", "Payment", "Payout", "Refund", "Others"]) expect(status.textContent).toContain(label);
});
