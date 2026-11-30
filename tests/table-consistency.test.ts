import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Every table row in CREOMS looks the same: lists use the shared table (`components/ui/table.tsx`), either its
 * components or, for the lists laid out on a grid, its TABLE_HEAD_ROW / TABLE_ROW classes.
 */
const SOURCES = globSync("{features,components,app}/**/*.tsx").filter((file) => file !== "components/ui/table.tsx");
const read = (file: string) => readFileSync(file, "utf8");

describe("one row style across CREOMS", () => {
  it("builds no table by hand: every <table> is the shared Table", () => {
    expect(SOURCES.filter((file) => /<table[\s>]/.test(read(file)))).toEqual([]);
  });

  it("has no hand-styled list rows or headers left", () => {
    const handmade = [
      /py-\[11px\]/, // the row height lives in TABLE_ROW / TABLE_CELL
      /border-b[^"]*py-1\.5 text-xs font-medium/, // the header lives in TABLE_HEAD_ROW / TABLE_HEAD_CELL
      /mb-2 rounded-xl border border-\[#e6e1ee\] bg-white px-2/, // the old card-per-row Payments rows
    ];
    const offenders = SOURCES.filter((file) => handmade.some((pattern) => pattern.test(read(file))));
    expect(offenders).toEqual([]);
  });

  it("lays the Transactions, Returns, Orders, Delivery, Tickets, Customers and Stock lists on the shared rows", () => {
    for (const file of [
      "features/orders/transactions-table.tsx", "features/returns/returns-table.tsx", "features/orders/order-table.tsx",
      "features/orders/delivery-list.tsx", "features/tickets/ticket-rows.tsx", "features/customer-profiles/customer-list.tsx",
      "features/orders/stock-view.tsx", "features/reports/staff-table.tsx", "features/returns/return-table.tsx",
    ]) {
      expect(read(file), file).toMatch(/from "@\/components\/ui\/table"/);
    }
  });
});
