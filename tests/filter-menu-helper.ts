import { fireEvent, screen } from "@testing-library/react";

type Matcher = string | RegExp;

// jsdom has no layout: Radix menus measure and scroll. Importing this helper stubs both.
if (typeof window !== "undefined") {
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A "Field: value ⌄" dropdown's button: Sort, or one filter field ("Courier: All"). */
export const dropdownButton = (field: string, value?: Matcher) =>
  screen.getByRole("button", {
    name: value === undefined ? new RegExp(`^${escape(field)}: `)
      : typeof value === "string" ? `${field}: ${value}` : new RegExp(`^${escape(field)}: ${value.source}`),
  });

/** Opens a dropdown (Radix opens a menu from the keyboard in jsdom), closing any other first. */
export function openDropdown(field: string) {
  const open = screen.queryByRole("menu");
  if (open?.getAttribute("aria-label") === field) return;
  if (open) fireEvent.keyDown(open, { key: "Escape" });
  fireEvent.keyDown(dropdownButton(field), { key: "Enter" });
}

/** A row in the open dropdown. */
export const dropdownChoice = (option: Matcher) => screen.getByRole("menuitemradio", { name: option });

/** Chooses a value on a filter field's dropdown ("All" clears it). The dropdown closes. */
export function chooseFilter(field: string, option: Matcher) {
  openDropdown(field);
  fireEvent.click(dropdownChoice(option));
}

/** Chooses a row on the Sort dropdown, such as "Customer (A–Z)". */
export function chooseSort(option: Matcher) {
  chooseFilter("Sort", option);
}
