// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { CustomerSort } from "@/features/customer-profiles/customer-sort";

import { chooseSort, dropdownButton, openDropdown } from "./filter-menu-helper";

afterEach(() => { cleanup(); push.mockReset(); });

const hrefs = { "customerSince:asc": "/customer-profiles?sort=customerSince&dir=asc", "customerSince:desc": "/customer-profiles?sort=customerSince&dir=desc", "name:asc": "/customer-profiles?sort=name&dir=asc" };

describe("the Customers Sort dropdown", () => {
  it("shows the server's sort and links to the same address a column heading does", () => {
    render(<CustomerSort sort="customerSince" direction="desc" hrefs={hrefs} />);
    expect(dropdownButton("Sort", "Newest")).toBeTruthy();
    chooseSort("Oldest");
    expect(push).toHaveBeenLastCalledWith("/customer-profiles?sort=customerSince&dir=asc");
  });

  it("offers only Newest and Oldest (Clients have no Priority), and shows a column heading's sort on the button", () => {
    render(<CustomerSort sort="name" direction="asc" hrefs={hrefs} />);
    expect(dropdownButton("Sort", "Customer (A–Z)")).toBeTruthy();
    openDropdown("Sort");
    expect(screen.getAllByRole("menuitemradio").map((i) => i.textContent)).toEqual(["Newest", "Oldest"]);
  });
});
