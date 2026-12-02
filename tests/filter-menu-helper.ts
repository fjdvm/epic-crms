import { fireEvent, screen } from "@testing-library/react";

type Matcher = string | RegExp;

// jsdom has no layout: Radix menus measure and scroll. Importing this helper stubs both.
if (typeof window !== "undefined") {
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
}

/** The shared Filter menu's button; its name gains ", N on" while filters are ticked. */
export const filterButton = (name: Matcher = /^Filter/) => screen.getByRole("button", { name });

/** Opens the Filter menu (Radix opens a menu from the keyboard in jsdom). */
export function openFilter(name?: Matcher) {
  if (screen.queryByRole("menu")) return;
  fireEvent.keyDown(filterButton(name), { key: "Enter" });
}

/** A choice in the open Filter menu: a checkbox, or a radio in a one-value group. */
export function filterChoice(option: Matcher): HTMLElement {
  return screen.queryByRole("menuitemcheckbox", { name: option }) ?? screen.getByRole("menuitemradio", { name: option });
}

/** Ticks (or unticks) a choice in the Filter menu, opening it first. The menu stays open. */
export function tickFilter(option: Matcher, name?: Matcher) {
  openFilter(name);
  fireEvent.click(filterChoice(option));
}

/** Picks a "Sort by" option or an "Order" in the Sort menu, opening it first. */
export function chooseSort(option: Matcher) {
  if (!screen.queryByRole("group", { name: "Sort by" })) fireEvent.keyDown(screen.getByRole("button", { name: /^Sort(:|$)/ }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemradio", { name: option }));
}
