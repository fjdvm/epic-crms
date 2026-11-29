// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const back = vi.fn();
const nav = vi.hoisted(() => ({ pathname: "/orders" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ back }), usePathname: () => nav.pathname }));

import { BackButton } from "@/components/shared/back-button";
import { resetInAppHistory, useTrackInAppHistory } from "@/lib/navigation/in-app-history";

function Tracker() {
  useTrackInAppHistory();
  return null;
}

afterEach(() => {
  cleanup();
  back.mockClear();
  resetInAppHistory();
  nav.pathname = "/orders";
});

describe("BackButton", () => {
  it("opens the parent page when there is no CREOMS page to go back to", () => {
    render(<><Tracker /><BackButton href="/orders" label="Orders" /></>);
    const link = screen.getByRole("link", { name: "Back to Orders" });
    expect(link.getAttribute("href")).toBe("/orders");
    expect(link.textContent).toBe("Orders");
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(event);
    expect(back).not.toHaveBeenCalled();
  });

  it("goes back to the previous CREOMS page after moving within the app, keeping its filters", () => {
    const view = render(<><Tracker /><BackButton href="/orders" label="Orders" /></>);
    nav.pathname = "/orders/1042";
    view.rerender(<><Tracker /><BackButton href="/orders" label="Orders" /></>);
    const link = screen.getByRole("link", { name: "Back to Orders" });
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(event);
    expect(back).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves a Ctrl-click to the browser so the parent opens in a new tab", () => {
    const view = render(<><Tracker /><BackButton href="/orders" label="Orders" /></>);
    nav.pathname = "/orders/1042";
    view.rerender(<><Tracker /><BackButton href="/orders" label="Orders" /></>);
    fireEvent.click(screen.getByRole("link", { name: "Back to Orders" }), { ctrlKey: true });
    expect(back).not.toHaveBeenCalled();
  });
});
