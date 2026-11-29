// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { Combobox } from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";

import { selectOption } from "./select-option";

afterEach(cleanup);

const cities = [{ value: "mkt", label: "Makati" }, { value: "psg", label: "Pasig" }, { value: "tgg", label: "Taguig" }];

function view(props: Partial<React.ComponentProps<typeof Combobox>> = {}) {
  const onValueChange = vi.fn();
  render(<><Label required htmlFor="city">City</Label><Combobox id="city" aria-required value="" onValueChange={onValueChange} options={cities} placeholder="Select city" searchPlaceholder="Search city" {...props} /></>);
  return onValueChange;
}

it("looks like a Select: the placeholder until something is chosen, labelled and required", () => {
  view();
  const trigger = screen.getByRole("combobox", { name: "City" });
  expect(trigger.textContent).toBe("Select city");
  expect(trigger.getAttribute("aria-required")).toBe("true");
});

it("narrows the list as you type, and picks with the keyboard", () => {
  const onValueChange = view();
  fireEvent.click(screen.getByLabelText("City"));
  const input = screen.getByPlaceholderText("Search city");
  fireEvent.change(input, { target: { value: "pa" } });
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Pasig"]);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onValueChange).toHaveBeenCalledWith("psg", cities[1]);
  expect(screen.queryByPlaceholderText("Search city")).toBeNull();
});

it("says so when nothing matches", () => {
  view({ emptyText: "No city matches." });
  fireEvent.click(screen.getByLabelText("City"));
  fireEvent.change(screen.getByPlaceholderText("Search city"), { target: { value: "zzz" } });
  expect(screen.getByText("No city matches.")).toBeTruthy();
});

it("in async mode, hands each keystroke to the parent and shows its results unfiltered", () => {
  const onSearch = vi.fn();
  view({ onSearch, options: [{ value: "c2", label: "Mark Tan", description: "mark@example.com" }] });
  fireEvent.click(screen.getByLabelText("City"));
  fireEvent.change(screen.getByPlaceholderText("Search city"), { target: { value: "mark@" } });
  expect(onSearch).toHaveBeenLastCalledWith("mark@");
  expect(screen.getByRole("option", { name: /Mark Tan/ })).toBeTruthy();
});

it("shows the chosen option's label, or the parent's label for a value not in the list", () => {
  const { rerender } = render(<Combobox aria-label="Customer" value="mkt" onValueChange={() => {}} options={cities} />);
  expect(screen.getByRole("combobox", { name: "Customer" }).textContent).toBe("Makati");
  rerender(<Combobox aria-label="Customer" value="c9" selectedLabel="Maria Santos" onValueChange={() => {}} options={[]} />);
  expect(screen.getByRole("combobox", { name: "Customer" }).textContent).toBe("Maria Santos");
});

it("can be picked with the shared test helper", () => {
  const onValueChange = view();
  selectOption("City", "Taguig");
  expect(onValueChange).toHaveBeenCalledWith("tgg", cities[2]);
});
