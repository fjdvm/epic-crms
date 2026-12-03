// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PRIORITY_SORT, sortKind, sortLabel } from "@/components/shared/table-controls/sort-menu";
import { StateSortHeader, TableSortMenu, useTableState } from "@/components/shared/table-controls/use-table-state";
import { rankThenOldest, type ColumnDef } from "@/lib/table/sort-filter";

import { chooseSort, dropdownButton, dropdownChoice, openDropdown } from "./filter-menu-helper";

afterEach(cleanup);

interface Row { id: number; name: string; urgent: boolean; at: string; total: number }
const ROWS: Row[] = [
  { id: 1, name: "Bea", urgent: false, at: "2026-11-01", total: 300 },
  { id: 2, name: "Ana", urgent: true, at: "2026-11-03", total: 100 },
  { id: 3, name: "Cy", urgent: true, at: "2026-11-02", total: 200 },
];
const COLUMNS: ColumnDef<Row>[] = [
  { key: "name", label: "Customer", sortValue: (r) => r.name },
  { key: "at", label: "Date", sortValue: (r) => r.at },
  { key: "total", label: "Total", sortValue: (r) => r.total },
];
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

describe("sort labels", () => {
  it("name the direction by what is compared", () => {
    expect(sortLabel("Priority", "priority", "asc")).toBe("Priority");
    expect(sortLabel("Priority", "priority", "desc")).toBe("Priority (least urgent)");
    expect(sortLabel("Customer", "text", "asc")).toBe("Customer (A–Z)");
    expect(sortLabel("Date", "date", "desc")).toBe("Date (newest)");
    expect(sortLabel("Total", "number", "asc")).toBe("Total (lowest)");
  });

  it("read the kind off the first value, unless it is given", () => {
    expect(sortKind({ key: "at", label: "Date", sortValue: () => "2026-11-01T00:00:00Z" }, [{}])).toBe("date");
    expect(sortKind({ key: "at", label: "Date", sortValue: () => new Date() }, [{}])).toBe("date");
    expect(sortKind({ key: "n", label: "Total", sortValue: () => 5 }, [{}])).toBe("number");
    expect(sortKind({ key: "n", label: "Name", sortValue: () => "Ana" }, [{}])).toBe("text");
    expect(sortKind({ key: "n", label: "Name", kind: "date" }, [])).toBe("date");
    expect(sortKind({ key: "priority", label: "Priority" })).toBe("priority");
  });
});

describe("the Sort dropdown", () => {
  it("opens on Priority: the most urgent first, the oldest first within", () => {
    render(<Table />);
    expect(dropdownButton("Sort", "Priority")).toBeTruthy();
    expect(order()).toEqual([3, 2, 1]);
  });

  it("is one flat list, each row naming its direction, with a check on the chosen one", () => {
    render(<Table />);
    openDropdown("Sort");
    expect(screen.getAllByRole("menuitemradio").map((i) => i.textContent)).toEqual(
      ["Priority", "Customer (A–Z)", "Date (newest)", "Total (highest)"],
    );
    expect(dropdownChoice("Priority").getAttribute("aria-checked")).toBe("true");
  });

  it("sorts by the chosen row, and highlights while it is not the default", () => {
    render(<Table />);
    chooseSort("Customer (A–Z)");
    expect(order()).toEqual([2, 1, 3]);
    expect(dropdownButton("Sort", "Customer (A–Z)").className).toContain("border-[#5b2a86]");
    chooseSort("Total (highest)");
    expect(order()).toEqual([1, 3, 2]);
    chooseSort("Date (newest)");
    expect(order()).toEqual([2, 3, 1]);
    chooseSort("Priority");
    expect(order()).toEqual([3, 2, 1]);
  });

  it("follows a column heading: a reversed sort shows on the button with no row ticked", () => {
    render(<Table />);
    chooseSort("Customer (A–Z)");
    fireEvent.click(screen.getByRole("button", { name: "Customer, sorted ascending" }));
    expect(order()).toEqual([3, 1, 2]);
    expect(dropdownButton("Sort", "Customer (Z–A)")).toBeTruthy();
    openDropdown("Sort");
    expect(screen.getAllByRole("menuitemradio").every((i) => i.getAttribute("aria-checked") === "false")).toBe(true);
  });
});
