// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PRIORITY_SORT } from "@/components/shared/table-controls/sort-menu";
import { StateSortHeader, TableSortMenu, useTableState } from "@/components/shared/table-controls/use-table-state";
import { rankThenOldest, type ColumnDef } from "@/lib/table/sort-filter";

import { chooseSort } from "./filter-menu-helper";

afterEach(cleanup);

interface Row { id: number; name: string; urgent: boolean; at: string }
const ROWS: Row[] = [
  { id: 1, name: "Bea", urgent: false, at: "2026-11-01" },
  { id: 2, name: "Ana", urgent: true, at: "2026-11-03" },
  { id: 3, name: "Cy", urgent: true, at: "2026-11-02" },
];
const COLUMNS: ColumnDef<Row>[] = [{ key: "name", label: "Customer", sortValue: (r) => r.name }];
const SORTS: ColumnDef<Row>[] = [{ key: "priority", label: "Priority", sortValue: (r) => rankThenOldest(r.urgent ? 0 : 1, r.at) }];

function Table() {
  const table = useTableState(ROWS, COLUMNS, { sorts: SORTS, initialSort: PRIORITY_SORT });
  return (
    <>
      <TableSortMenu state={table} />
      <StateSortHeader state={table} columnKey="name" />
      <ol aria-label="rows">{table.rows.map((r) => <li key={r.id}>{r.id}</li>)}</ol>
    </>
  );
}

const order = () => screen.getAllByRole("listitem").map((li) => Number(li.textContent));

describe("rankThenOldest", () => {
  it("orders by rank, then oldest first", () => {
    expect(rankThenOldest(0, "2026-12-01")).toBeLessThan(rankThenOldest(1, "2026-01-01"));
    expect(rankThenOldest(1, "2026-01-01")).toBeLessThan(rankThenOldest(1, "2026-02-01"));
  });
});

describe("the Sort menu", () => {
  it("opens on Priority: the most urgent first, the oldest first within", () => {
    render(<Table />);
    expect(screen.getByRole("button", { name: "Sort: Priority, Most urgent first" })).toBeTruthy();
    expect(order()).toEqual([3, 2, 1]);
  });

  it("sorts by another field and direction, and follows a column heading", () => {
    render(<Table />);
    chooseSort("Customer");
    expect(order()).toEqual([3, 1, 2]);
    chooseSort("Ascending");
    expect(order()).toEqual([2, 1, 3]);
    expect(screen.getByRole("button", { name: "Sort: Customer, Ascending" }).className).toContain("bg-[#efe6f8]");

    chooseSort("Priority");
    expect(order()).toEqual([3, 2, 1]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /Sort by Customer/ }));
    expect(screen.getByRole("button", { name: /^Sort: Customer/ })).toBeTruthy();
  });
});
