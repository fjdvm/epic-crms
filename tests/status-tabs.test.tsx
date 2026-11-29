// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmptyState } from "@/components/shared/empty-state";
import { StatusTabs } from "@/components/shared/status-tabs";

afterEach(cleanup);

describe("StatusTabs", () => {
  it("renders button tabs as a tablist, marks the active one and reports picks", () => {
    const onSelect = vi.fn();
    render(<StatusTabs label="Status" active="b" onSelect={onSelect} tabs={[{ key: "a", label: "A", count: 2 }, { key: "b", label: "B", count: 0 }]} />);
    expect(screen.getByRole("tablist", { name: "Status" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "B 0" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "A 2" }).getAttribute("aria-selected")).toBe("false");
    fireEvent.click(screen.getByRole("tab", { name: "A 2" }));
    expect(onSelect).toHaveBeenCalledWith("a");
  });

  it("renders link tabs in a nav with aria-current on the active one", () => {
    render(<StatusTabs label="Order tabs" active="all" tabs={[{ key: "all", label: "All", href: "/orders" }, { key: "paid", label: "Paid", href: "/orders?tab=paid" }]} />);
    expect(screen.getByRole("navigation", { name: "Order tabs" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "All" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Paid" }).getAttribute("aria-current")).toBeNull();
  });

  it("shows no count pill when the count is left out, and the filter row under the tabs", () => {
    render(<StatusTabs label="S" active="a" onSelect={() => {}} tabs={[{ key: "a", label: "Alone" }]}><span>Filters</span></StatusTabs>);
    expect(screen.getByRole("tab", { name: "Alone" })).toBeTruthy();
    expect(screen.getByText("Filters")).toBeTruthy();
  });
});

describe("EmptyState", () => {
  it("shows the title, the hint and an action", () => {
    render(<EmptyState title="No Orders here." description="Try another tab." action={<button type="button">Clear filters</button>} />);
    expect(screen.getByText("No Orders here.")).toBeTruthy();
    expect(screen.getByText("Try another tab.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeTruthy();
  });
});
