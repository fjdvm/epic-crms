// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ReturnListView } from "@/features/returns/return-list";
import {
  RETURN_STATUSES,
  type ReturnList,
  type ReturnRow,
  type ReturnStats,
  type ReturnStatus,
  type ReturnTab,
} from "@/features/returns/returns";

afterEach(cleanup);

const row = (overrides: Partial<ReturnRow>): ReturnRow => ({
  preferredResolution: "refund", finalResolution: null,
  id: 15,
  number: "RMA-15",
  orderId: 1042,
  customer: { id: "c1", name: "Maria Santos" },
  status: "requested",
  requestedAt: new Date("2026-10-20T00:00:00Z"),
  amount: 21_900,
  items: [{ orderLineId: 1, product: "Smooth tub", size: "250g", quantity: 2, price: 10_950 }],
  ...overrides,
});

const counts = (overrides: Partial<Record<ReturnStatus, number>>) =>
  Object.fromEntries(RETURN_STATUSES.map((s) => [s, overrides[s] ?? 0])) as Record<ReturnStatus, number>;

const list = (rows: ReturnRow[], overrides: Partial<ReturnList> = {}): ReturnList => ({
  rows,
  counts: counts({ requested: 3, approved: 2, "goods received": 1, refunded: 4, replaced: 7, declined: 1, cancelled: 5 }),
  page: 1,
  pageSize: 25,
  total: rows.length,
  totalPages: 1,
  ...overrides,
});

const STATS: ReturnStats = {
  openReturns: 6,
  requestedThisMonth: 3,
  deliveredThisMonth: 500,
  returnRate: 0.6,
  refundedThisMonth: 295_000,
};

function view(
  rows: ReturnRow[],
  options: { tab?: ReturnTab; stats?: ReturnStats | null; list?: Partial<ReturnList> } = {},
) {
  return render(
    <ReturnListView
      list={list(rows, options.list)}
      stats={options.stats === undefined ? STATS : options.stats}
      params={{ tab: options.tab ?? "pending", page: options.list?.page ?? 1 }}
    />,
  );
}

describe("the Returns page", () => {
  it("opens by Priority: waiting for a decision first, then approved, closed last", () => {
    view([
      row({ id: 1, number: "RMA-1", status: "refunded" }),
      row({ id: 2, number: "RMA-2", status: "approved" }),
      row({ id: 3, number: "RMA-3", status: "requested" }),
    ], { tab: "all" as ReturnTab });
    const numbers = screen.getAllByRole("link", { name: /^RMA-\d$/ }).map((l) => l.textContent);
    expect(numbers).toEqual(["RMA-3", "RMA-2", "RMA-1"]);
  });

  it("shows the stat cards from the read model, with no Replacements", () => {
    view([row({})]);

    const open = screen.getByText("Open requests").parentElement!;
    expect(within(open).getByText("6")).toBeTruthy();
    const rate = screen.getByText("Request rate").parentElement!;
    expect(within(rate).getByText("0.6%")).toBeTruthy();
    expect(within(rate).getByText("Of Orders delivered this month")).toBeTruthy();
    const refunded = screen.getByText("Refunded this month").parentElement!;
    expect(within(refunded).getByText("₱2,950.00")).toBeTruthy();
    expect(screen.queryByText("Replaced this month")).toBeNull();
  });

  it("says the stats are unavailable rather than showing zeros", () => {
    view([row({})], { stats: null });

    expect(screen.getAllByText("Unavailable")).toHaveLength(3);
  });

  it("has Pending, Refunded, Rejected and All tabs with their counts (owner's decision, 2026-12-06)", () => {
    view([row({})]);

    const tabs = within(screen.getByRole("navigation", { name: "Return tabs" })).getAllByRole("link");
    // Pending = Requested 3 + Approved 2 + Goods received 1; All also counts Replaced 7 and Cancelled 5 from before.
    expect(tabs.map((t) => t.textContent)).toEqual(["Pending 6", "Refunded 4", "Rejected 1", "All 23"]);
    expect(tabs[0].getAttribute("aria-current")).toBe("page");
    expect(tabs[1].getAttribute("href")).toBe("/refund-requests?tab=refunded");
    expect(tabs[3].getAttribute("href")).toBe("/refund-requests?tab=all");
    expect(tabs[0].getAttribute("href")).toBe("/refund-requests");
  });

  it("has the table columns, including Resolution, and no New return button", () => {
    view([row({})]);

    const headers = Array.from(document.querySelectorAll("[data-return-head] > div")).map((c) => c.textContent);
    expect(headers).toEqual(["Return", "Type", "Customer", "Order", "Items", "Resolution", "Status", "Requested"]);
    expect(screen.queryByText(/new return/i)).toBeNull();
  });

  it("shows a Return's number, Customer, Order, items, status and requested date", () => {
    view([
      row({
        items: [
          { orderLineId: 1, product: "Smooth tub", size: "250g", quantity: 2, price: 1 },
          { orderLineId: 2, product: "Powder", size: "100g", quantity: 1, price: 1 },
        ],
      }),
    ]);

    const r = document.querySelector("[data-return-row]") as HTMLElement;
    expect(r.id).toBe("return-15");
    expect(within(r).getByText("RMA-15")).toBeTruthy();
    expect(within(r).getByText("Maria Santos")).toBeTruthy();
    expect(within(r).getByRole("link", { name: "#1042" }).getAttribute("href")).toBe("/orders/1042");
    expect(within(r).getByText("Smooth tub ×2, Powder ×1")).toBeTruthy();
    expect(within(r).getByText("Pending Review")).toBeTruthy();
    expect(within(r).getByText("20 Oct 2026")).toBeTruthy();
  });

  it("opens the Return from anywhere on its row, while the Order link keeps its own target", () => {
    view([row({})]);
    const r = document.querySelector("[data-return-row]") as HTMLElement;
    expect(r.className).toContain("relative");
    const open = within(r).getByRole("link", { name: "RMA-15" });
    expect(open.getAttribute("href")).toBe("/refund-requests/15");
    expect(open.className).toContain("after:inset-0");
    expect(within(r).getByRole("link", { name: "#1042" }).className).toContain("z-10");
  });

  it("reads Refund until decided, whatever an older request preferred; a decided Return shows its decision", () => {
    view([
      row({ id: 1, number: "RMA-1", preferredResolution: "replacement" }),
      row({ id: 2, number: "RMA-2", preferredResolution: "refund", finalResolution: "replacement", status: "replaced" }),
    ], { tab: "all" });

    const [pending, decided] = Array.from(document.querySelectorAll<HTMLElement>("[data-return-row]"));
    expect(within(pending).getByText("Refund")).toBeTruthy();
    expect(within(pending).queryByText("Replacement")).toBeNull();
    expect(within(decided).getByText("Replacement")).toBeTruthy();
  });

  it("keeps the read model's order of rows", () => {
    view([row({ id: 3, number: "RMA-3" }), row({ id: 9, number: "RMA-9" })]);

    const rows = Array.from(document.querySelectorAll("[data-return-row]"));
    expect(rows[0].textContent).toContain("RMA-3");
    expect(rows[1].textContent).toContain("RMA-9");
  });

  it("says when a tab has no Returns", () => {
    view([], { tab: "declined" });

    expect(screen.getByText("No Rejected Returns.")).toBeTruthy();
  });

  it("pages through a long tab, keeping the tab in the links", () => {
    view([row({})], { tab: "refunded", list: { page: 2, totalPages: 3 } });

    expect(screen.getByText("Page 2 of 3")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Previous/ }).getAttribute("href")).toBe("/refund-requests?tab=refunded");
    expect(screen.getByRole("link", { name: /Next/ }).getAttribute("href")).toBe("/refund-requests?tab=refunded&page=3");
  });
});
