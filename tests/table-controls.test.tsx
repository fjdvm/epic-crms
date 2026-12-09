// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  StateSortHeader,
  stateAriaSort,
  TableToolbar,
  useTableState,
} from "@/components/shared/table-controls/use-table-state";
import { ListToolbar } from "@/components/shared/table-controls/table-toolbar";
import type { ColumnDef } from "@/lib/table/sort-filter";
import { dropdownButton } from "./filter-menu-helper";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/x",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(cleanup);

interface Row { id: number; name: string; total: number; status: string }

const ROWS: Row[] = [
  { id: 1, name: "Maria", total: 300, status: "Paid" },
  { id: 2, name: "Ana", total: 100, status: "Unpaid" },
  { id: 3, name: "Bea", total: 200, status: "Paid" },
];

const COLUMNS: ColumnDef<Row>[] = [
  { key: "name", label: "Customer", sortValue: (r) => r.name, searchText: (r) => r.name },
  { key: "total", label: "Total", sortValue: (r) => r.total },
  { key: "status", label: "Payment", filter: { label: "Payment", value: (r) => r.status } },
];

function Table() {
  const table = useTableState(ROWS, COLUMNS);
  return (
    <>
      <TableToolbar state={table} label="Search and filter" searchLabel="Search" placeholder="Search" />
      <table>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c.key} aria-sort={stateAriaSort(table, c.key)}>
                <StateSortHeader state={table} columnKey={c.key} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.id} data-row>
              <td>{r.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const names = () => Array.from(document.querySelectorAll("[data-row]")).map((r) => r.textContent);

describe("a table held in memory", () => {
  it("keeps the order it was given until a heading is clicked, then sorts descending and flips", () => {
    render(<Table />);
    expect(names()).toEqual(["Maria", "Ana", "Bea"]);
    const total = screen.getByRole("button", { name: "Sort by Total" });
    expect(total.closest("th")?.getAttribute("aria-sort")).toBe("none");

    fireEvent.click(total);
    expect(names()).toEqual(["Maria", "Bea", "Ana"]);
    const sorted = screen.getByRole("button", { name: "Total, sorted descending" });
    expect(sorted.closest("th")?.getAttribute("aria-sort")).toBe("descending");

    fireEvent.click(sorted);
    expect(names()).toEqual(["Ana", "Bea", "Maria"]);
    expect(screen.getByRole("button", { name: "Total, sorted ascending" })).toBeTruthy();
  });

  it("shows a column that cannot sort as plain text", () => {
    render(<Table />);
    expect(screen.queryByRole("button", { name: /^Sort by Payment|^Payment, sorted/ })).toBeNull();
  });

  it("searches as it is typed, and Clear filters brings every row back", () => {
    render(<Table />);
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();

    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "an" } });
    expect(names()).toEqual(["Ana"]);

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(names()).toEqual(["Maria", "Ana", "Bea"]);
    expect((screen.getByLabelText("Search") as HTMLInputElement).value).toBe("");
  });

  it("offers a dropdown filter for a column with fixed values", () => {
    render(<Table />);
    expect(dropdownButton("Payment", "All")).toBeTruthy();
  });
});

describe("the list pages' toolbar", () => {
  it("puts the search on the left and the filters on the right", () => {
    function Split() {
      const table = useTableState(ROWS, COLUMNS);
      return <TableToolbar state={table} label="Search and filter" searchLabel="Search" placeholder="Search" split />;
    }
    const { container } = render(<Split />);
    const search = container.querySelector("[data-toolbar-search]")!;
    const menus = container.querySelector("[data-toolbar-menus]")!;
    expect(search.querySelector('input[type="search"]')).toBeTruthy();
    expect(search.compareDocumentPosition(menus) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(menus.textContent).toContain("Payment:");
    expect(screen.getByRole("search", { name: "Search and filter" }).className).toContain("justify-between");
  });

  it("keeps the menus on the right when the page has no search", () => {
    const { container } = render(<ListToolbar label="Filter"><button type="button">Sort: Newest</button></ListToolbar>);
    expect(container.querySelector("[data-toolbar-search]")).toBeNull();
    expect(container.querySelector("[data-toolbar-menus]")!.className).toContain("justify-end");
  });
});
