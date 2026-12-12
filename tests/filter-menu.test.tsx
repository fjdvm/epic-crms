// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { FilterMenu, type FilterGroup } from "@/components/shared/table-controls/filter-menu";

import { chooseFilter, dropdownButton, dropdownChoice, dropdownChoices, openDropdown } from "./filter-menu-helper";

afterEach(cleanup);

function Menu({ initial = {} }: { initial?: Record<string, string[]> }) {
  const [chosen, setChosen] = useState<Record<string, string[]>>(initial);
  const groups: FilterGroup[] = [
    { key: "courier", label: "Courier", options: [{ value: "lalamove", label: "Lalamove" }, { value: "grab", label: "Grab" }], selected: chosen.courier ?? [] },
    { key: "payment", label: "Payment", options: [{ value: "cod", label: "Cash on Delivery" }], selected: chosen.payment ?? [] },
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

describe("the filter dropdowns", () => {
  it("shows one Filter dropdown with a section per field with choices, and none for a field with nothing to choose", () => {
    render(<Menu />);
    expect(screen.getByRole("button", { name: "Filter: All" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Courier/ })).toBeNull();
    expect(dropdownButton("Courier", "All")).toBeTruthy();
    expect(dropdownButton("Payment", "All")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Nothing here/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    openDropdown("Courier");
    expect(dropdownChoices().map((i) => i.textContent)).toEqual(["All", "Lalamove", "Grab"]);
    expect(screen.queryByRole("group", { name: "Nothing here" })).toBeNull();
    expect(dropdownChoice("All").getAttribute("aria-checked")).toBe("true");
  });

  it("chooses one value per field, names it on the button and ticks it", () => {
    render(<Menu />);
    openDropdown("Courier");
    fireEvent.click(dropdownChoice("Lalamove"));
    // The list stays open so several fields can be set at once.
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Filter: Lalamove" })).toBeTruthy();
    chooseFilter("Courier", "Grab");
    chooseFilter("Payment", "Cash on Delivery");
    expect(chosen()).toEqual({ courier: ["grab"], payment: ["cod"] });
    expect(dropdownButton("Courier", "Grab").className).toContain("border-[#5b2a86]");
    expect(screen.getByRole("button", { name: "Filter: 2 applied" })).toBeTruthy();
    openDropdown("Courier");
    expect(dropdownChoice("Grab").getAttribute("aria-checked")).toBe("true");
    expect(dropdownChoice("Lalamove").getAttribute("aria-checked")).toBe("false");
  });

  it("'All' clears a field, and Clear filters clears them all", () => {
    render(<Menu />);
    chooseFilter("Courier", "Grab");
    chooseFilter("Courier", "All");
    expect(chosen()).toEqual({ courier: [] });
    chooseFilter("Courier", "Grab");
    chooseFilter("Payment", "Cash on Delivery");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(chosen()).toEqual({});
    expect(dropdownButton("Courier", "All")).toBeTruthy();
  });

  it("keeps a chosen value no row has, so it shows and can be cleared", () => {
    render(<Menu initial={{ courier: ["Grab Express"] }} />);
    expect(dropdownButton("Courier", "Grab Express")).toBeTruthy();
    chooseFilter("Courier", "All");
    expect(chosen()).toEqual({ courier: [] });
  });
});
