// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { CustomerSort } from "@/features/customer-profiles/customer-sort";

import { chooseSort, dropdownButton } from "./filter-menu-helper";

afterEach(() => { cleanup(); push.mockReset(); });

const hrefs = { "name:asc": "/customer-profiles?sort=name&dir=asc", "totalSpent:desc": "/customer-profiles?sort=totalSpent&dir=desc" };

describe("the Customers Sort dropdown", () => {
  it("shows the server's sort and links to the same address a column heading does", () => {
    render(<CustomerSort sort="customerSince" direction="desc" hrefs={hrefs} />);
    expect(dropdownButton("Sort", "Customer since (newest)")).toBeTruthy();
    chooseSort("Customer (A–Z)");
    expect(push).toHaveBeenLastCalledWith("/customer-profiles?sort=name&dir=asc");
    chooseSort("Total spent (highest)");
    expect(push).toHaveBeenLastCalledWith("/customer-profiles?sort=totalSpent&dir=desc");
  });
});
