// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { FilterMenu, type FilterGroup } from "@/components/shared/table-controls/filter-menu";

import { filterButton, filterChoice, openFilter, tickFilter } from "./filter-menu-helper";

afterEach(cleanup);

function Menu({ single = false }: { single?: boolean }) {
  const [chosen, setChosen] = useState<Record<string, string[]>>({});
  const groups: FilterGroup[] = [
    { key: "courier", label: "Courier", single, options: [{ value: "lalamove", label: "Lalamove" }, { value: "grab", label: "Grab" }], selected: chosen.courier ?? [] },
    { key: "payment", label: "Payment", single, options: [{ value: "cod", label: "Cash on Delivery" }], selected: chosen.payment ?? [] },
    { key: "empty", label: "Nothing here", options: [], selected: [] },
  ];
  return (
    <>
      <FilterMenu groups={groups} onChange={(key, values) => setChosen((c) => ({ ...c, [key]: values }))} onClear={() => setChosen({})} />
      <output aria-label="chosen">{JSON.stringify(chosen)}</output>
    </>
  );
}

const chosen = () => JSON.parse(screen.getByLabelText("chosen").textContent ?? "{}");

describe("the Filter menu", () => {
  it("shows a group per field with choices, and hides a field with nothing to choose", () => {
    render(<Menu />);
    expect(filterButton("Filter")).toBeTruthy();
    openFilter();
    expect(screen.getByRole("group", { name: "Courier" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Payment" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Nothing here" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Clear filters" })).toBeNull();
  });

  it("ticks several values in a group, stays open, and counts them on the button", () => {
    render(<Menu />);
    tickFilter("Lalamove");
    tickFilter("Grab");
    tickFilter("Cash on Delivery");
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(chosen()).toEqual({ courier: ["lalamove", "grab"], payment: ["cod"] });
    expect(filterChoice("Lalamove").getAttribute("aria-checked")).toBe("true");
    expect(filterButton("Filter, 3 on")).toBeTruthy();

    tickFilter("Lalamove");
    expect(chosen()).toEqual({ courier: ["grab"], payment: ["cod"] });
  });

  it("clears every group at once", () => {
    render(<Menu />);
    tickFilter("Grab");
    tickFilter("Cash on Delivery");
    fireEvent.click(screen.getByRole("menuitem", { name: "Clear filters" }));
    expect(chosen()).toEqual({});
    expect(filterButton("Filter")).toBeTruthy();
  });

  it("keeps one value in a one-value group: a new choice replaces it, the same one clears it", () => {
    render(<Menu single />);
    tickFilter("Lalamove");
    tickFilter("Grab");
    expect(chosen()).toEqual({ courier: ["grab"] });
    expect(filterChoice("Grab").getAttribute("aria-checked")).toBe("true");
    tickFilter("Grab");
    expect(chosen()).toEqual({ courier: [] });
  });
});
