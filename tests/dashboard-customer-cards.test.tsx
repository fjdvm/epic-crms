// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CustomersCard, CustomersSkeleton, CUSTOMERS_PAGE_SIZE, type CustomersPromises } from "@/features/dashboard/customer-cards";
import type { DashboardCustomer } from "@/features/dashboard/customers";

afterEach(cleanup);

const person = (id: string, extra: Partial<DashboardCustomer> = {}): DashboardCustomer => ({
  id, name: `Customer ${id}`, email: `${id}@example.com`, orders: 0, lastOrder: null, since: "2026-12-08T02:00:00Z", ...extra,
});
const many = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => person(`${prefix}${i + 1}`));

function promises(over: Partial<{ [K in keyof CustomersPromises]: Awaited<CustomersPromises[K]> }> = {}): CustomersPromises {
  return {
    stages: Promise.resolve(over.stages ?? { ok: true, counts: { new: 7, "first-order": 0, repeat: 1, "at-risk": 0, lost: 0 }, customers: {
      new: many(7, "n"), "first-order": [], repeat: [person("r1", { orders: 3, lastOrder: "2026-12-10T02:00:00Z" })], "at-risk": [], lost: [],
    } }),
    newCustomers: Promise.resolve(over.newCustomers ?? { ok: true, current: 2, previous: 0 }),
    newCustomerList: Promise.resolve(over.newCustomerList ?? { ok: true, customers: [person("j1"), person("j2")] }),
    leads: Promise.resolve(over.leads ?? { ok: true, count: 1 }),
  };
}

async function show(p = promises()) {
  await act(async () => { render(<CustomersCard promises={p} periodLabel="Dec 7 – Dec 13, 2026" />); });
}

const tab = (name: RegExp) => screen.getByRole("tab", { name });

describe("Customers card", () => {
  it("is one card with a tab per Stage and New Customers, each with its count", async () => {
    await show();

    expect(screen.getAllByRole("heading")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Customers" })).toBeTruthy();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "No Orders yet 7", "First order 0", "Repeat 1", "At risk 0", "Lost 0", "New Customers 2",
    ]);
    expect(tab(/No Orders yet/).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(/^As of today/)).toBeTruthy();
  });

  it("pages a Stage's Customers and links each to their profile and the full list", async () => {
    await show();
    const list = () => screen.getByRole("list", { name: "No Orders yet Customers" });

    expect(within(list()).getAllByRole("link")).toHaveLength(CUSTOMERS_PAGE_SIZE);
    expect(within(list()).getByRole("link", { name: /Customer n1/ }).getAttribute("href")).toBe("/customer-profiles/n1");
    expect(screen.getByText("1–5 of 7")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("6–7 of 7")).toBeTruthy();
    expect(within(list()).getAllByRole("link")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "View in Customers →" }).getAttribute("href")).toBe("/customer-profiles?stage=new");
  });

  it("switches tabs at once, back to the first page, with an empty state", async () => {
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    fireEvent.click(tab(/Repeat/));
    expect(within(screen.getByRole("list", { name: "Repeat Customers" })).getByText("3 Orders")).toBeTruthy();
    expect(screen.getByText("1–1 of 1")).toBeTruthy();
    expect(screen.getByText(/Last Order Dec 10, 2026/)).toBeTruthy();

    fireEvent.click(tab(/At risk/));
    expect(screen.getByText("No Customers match.")).toBeTruthy();
    expect(screen.getByText("Try another stage.")).toBeTruthy();
    expect(screen.getByText("0 of 0")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View in Customers →" }).getAttribute("href")).toBe("/customer-profiles?stage=at-risk");
  });

  it("shows the period's sign-ups with the comparison and Leads on the New Customers tab", async () => {
    await show();
    await act(async () => { fireEvent.click(tab(/New Customers/)); });

    expect(screen.getByText("New Customers · Dec 7 – Dec 13, 2026")).toBeTruthy();
    expect(screen.getByText("No Customers last period")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "New Customers" })).getAllByRole("link")).toHaveLength(2);
    expect(screen.getAllByText("Joined Dec 8, 2026")).toHaveLength(2);
    expect(screen.getByText("Unverified Leads (as of today): 1")).toBeTruthy();
  });

  it("shows the empty state on a period with no sign-ups", async () => {
    await show(promises({ newCustomers: { ok: true, current: 0, previous: 0 }, newCustomerList: { ok: true, customers: [] } }));
    await act(async () => { fireEvent.click(tab(/New Customers/)); });

    expect(screen.getByText("No Customers match.")).toBeTruthy();
    expect(screen.getByText("Try another period.")).toBeTruthy();
    expect(screen.getByText("0 of 0")).toBeTruthy();
  });

  it("says when only the most recent Customers are listed", async () => {
    await show(promises({ newCustomers: { ok: true, current: 150, previous: 100 }, newCustomerList: { ok: true, customers: many(100, "j") } }));
    await act(async () => { fireEvent.click(tab(/New Customers/)); });

    expect(screen.getByText("Showing the 100 most recent of 150.")).toBeTruthy();
    expect(screen.getByText("↑ 50% vs previous period")).toBeTruthy();
  });

  it("fails one part without hiding the rest", async () => {
    await show(promises({ stages: { ok: false }, leads: { ok: false } }));

    expect(screen.getByText("Couldn't load")).toBeTruthy();
    expect(tab(/No Orders yet/).textContent).toBe("No Orders yet –");
    await act(async () => { fireEvent.click(tab(/New Customers/)); });
    expect(within(screen.getByRole("list", { name: "New Customers" })).getAllByRole("link")).toHaveLength(2);
    expect(screen.getByText("Unverified Leads (as of today): Couldn't load")).toBeTruthy();
  });

  it("shows the list skeleton at once while the figures load", () => {
    const pending = new Promise<never>(() => {});
    render(<CustomersCard promises={{ stages: pending, newCustomers: pending, newCustomerList: pending, leads: pending }} periodLabel="Today" />);

    expect(screen.getByRole("heading", { name: "Customers" })).toBeTruthy();
    expect(screen.getAllByRole("tab")).toHaveLength(6);
    expect(screen.getByRole("status", { name: "Loading Customers list" })).toBeTruthy();
  });

  it("labels its page skeleton", () => {
    render(<CustomersSkeleton />);
    expect(screen.getByRole("status", { name: "Loading Customers" })).toBeTruthy();
  });
});
