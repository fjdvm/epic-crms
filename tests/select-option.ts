import { fireEvent, screen, type Matcher } from "@testing-library/react";

type Scope = Pick<typeof screen, "getByLabelText">;

// jsdom has no layout: Radix Select scrolls the chosen option into view, and the Combobox's
// list (cmdk) watches its size. Importing this helper stubs both.
if (typeof window !== "undefined") {
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
}

/**
 * Picks an option in a shadcn (Radix) Select or the shared `Combobox`, found by its label.
 * Pass `within(dialog)` as `scope` when the label is not unique on the page. The options
 * open in a portal, so they are looked up on the whole screen.
 */
export function selectOption(label: Matcher, option: string | RegExp, scope: Scope = screen) {
  const trigger = scope.getByLabelText(label);
  // A Combobox opens like a Popover (on click); a Radix Select opens from the keyboard.
  if (trigger.hasAttribute("data-combobox")) fireEvent.click(trigger);
  else fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: option }));
}
