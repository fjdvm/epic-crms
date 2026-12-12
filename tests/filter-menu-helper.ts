import { fireEvent, screen, within } from "@testing-library/react";

type Matcher = string | RegExp;

// jsdom has no layout: Radix menus measure and scroll. Importing this helper stubs both.
if (typeof window !== "undefined") {
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Lists have one Filter and one Sort dropdown (2026-12-12); any other field is a section inside Filter. */
const OWN_BUTTON = new Set(["Sort", "Filter"]);

const buttonNamed = (field: string, value?: Matcher) =>
  screen.getByRole("button", {
    name: value === undefined ? new RegExp(`^${escape(field)}: `)
      : typeof value === "string" ? `${field}: ${value}` : new RegExp(`^${escape(field)}: ${value.source}`),
  });

/** The field whose rows `dropdownChoice` reads: a section of the open Filter list, or the whole open list. */
let section: string | null = null;

function closeMenus() {
  const open = screen.queryByRole("menu");
  if (open) fireEvent.keyDown(open, { key: "Escape" });
}

/**
 * A dropdown's button: Sort or Filter by name, or for a filter field ("Courier", "All") the Filter button, once the
 * field's ticked row in the Filter list matches the value (throws, like `getBy`, when it does not).
 */
export function dropdownButton(field: string, value?: Matcher) {
  if (OWN_BUTTON.has(field)) return buttonNamed(field, value);
  openDropdown(field);
  if (value !== undefined) {
    const ticked = within(screen.getByRole("group", { name: field }))
      .getAllByRole("menuitemradio").find((item) => item.getAttribute("aria-checked") === "true");
    const text = ticked?.textContent ?? "";
    const matches = typeof value === "string" ? text === value : new RegExp(`^${value.source}`).test(text);
    if (!matches) throw new Error(`${field} shows "${text}", not ${String(value)}`);
  }
  closeMenus();
  return buttonNamed("Filter");
}

/** Opens a dropdown (Radix opens a menu from the keyboard in jsdom): Sort, or the Filter list at a field's section. */
export function openDropdown(field: string) {
  const own = OWN_BUTTON.has(field);
  section = own ? null : field;
  const target = own ? field : "Filter";
  const open = screen.queryByRole("menu");
  if (open?.getAttribute("aria-label") === target) return;
  if (open) fireEvent.keyDown(open, { key: "Escape" });
  fireEvent.keyDown(buttonNamed(target), { key: "Enter" });
}

/** A row in the open dropdown (in the field's section of the Filter list). */
export const dropdownChoice = (option: Matcher) =>
  (section ? within(screen.getByRole("group", { name: section })) : screen).getByRole("menuitemradio", { name: option });

/** The rows of the open dropdown (in the field's section of the Filter list). */
export const dropdownChoices = () =>
  (section ? within(screen.getByRole("group", { name: section })) : screen).getAllByRole("menuitemradio");

/** Chooses a value on a filter field ("All" clears it), or a Sort row; then closes the list. */
export function chooseFilter(field: string, option: Matcher) {
  openDropdown(field);
  fireEvent.click(dropdownChoice(option));
  closeMenus();
}

/** Chooses a row on the Sort dropdown, such as "Customer (A–Z)". */
export function chooseSort(option: Matcher) {
  chooseFilter("Sort", option);
}
