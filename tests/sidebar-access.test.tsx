// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Sidebar } from "@/components/layout/sidebar";
import { StaffProvider } from "@/components/layout/staff-context";
import { SidebarProvider } from "@/components/ui/sidebar";

const path = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));

/** The sidebar's Module page links, without Settings, which everyone has for their own Email notifications. */
const pageLinks = () => screen.getAllByRole("link").filter((link) => link.textContent !== "Settings");

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  path.current = "/";
  cleanup();
  vi.unstubAllGlobals();
});

const ada = { name: "Ada Okafor", id: "ada", username: "ada.okafor", email: "ada@brenraphaels.test", role: "Customer Support" };

function renderSidebar(permittedPages: string[]) {
  return render(
    <StaffProvider staff={ada} permittedPages={permittedPages}>
      <SidebarProvider defaultOpen>
        <Sidebar />
      </SidebarProvider>
    </StaffProvider>,
  );
}

describe("the sidebar", () => {
  it("lists a page the Staff member holds a Module for", async () => {
    renderSidebar(["/customer-profiles"]);

    expect(await screen.findByRole("link", { name: "Customers" })).toBeTruthy();
  });

  it("omits pages the Staff member holds no Module for", async () => {
    renderSidebar([]);
    await screen.findByText("Ada Okafor");

    expect(screen.queryByRole("link", { name: "Customers" })).toBeNull();
  });

  it("no longer lists Senior/PWD checks in the sidebar, even with the Senior/PWD page", async () => {
    renderSidebar(["/customer-profiles", "/customer-profiles/senior-pwd"]);
    await screen.findByRole("link", { name: "Customers" });
    expect(screen.queryByRole("link", { name: "Senior/PWD checks" })).toBeNull();
  });

  it("groups Customers under BUSINESS and shows the system name", async () => {
    renderSidebar(["/customer-profiles"]);

    expect(await screen.findByText("BUSINESS")).toBeTruthy();
    expect(screen.getByText("Customer Relation & Ecommerce Ordering Management System")).toBeTruthy();
    expect(pageLinks()).toHaveLength(1);
    // Settings is always there, whatever the Modules: Staff open their own Email notifications in it.
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings/email-notifications");
    expect(screen.queryByRole("link", { name: "Email notifications" })).toBeNull();
  });

  it("omits the BUSINESS group when no page is permitted", async () => {
    renderSidebar([]);
    await screen.findByText("Ada Okafor");

    expect(screen.queryByText("BUSINESS")).toBeNull();
  });

  it("shows the Tickets and Conversations tabs only with the Tickets pages permitted", async () => {
    renderSidebar(["/customer-profiles", "/tickets", "/conversations"]);

    expect(await screen.findByRole("link", { name: "Tickets" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Conversations" })).toBeTruthy();
  });

  it("hides the Tickets and Conversations tabs without the Tickets Module", async () => {
    renderSidebar(["/customer-profiles"]);
    await screen.findByRole("link", { name: "Customers" });

    expect(screen.queryByRole("link", { name: "Tickets" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Conversations" })).toBeNull();
  });

  it("puts Tickets and Conversations under their own SUPPORT label, after BUSINESS", async () => {
    renderSidebar(["/customer-profiles", "/tickets", "/conversations"]);

    const business = await screen.findByText("BUSINESS");
    const support = screen.getByText("SUPPORT");

    expect(business.compareDocumentPosition(support) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pageLinks().map((link) => link.textContent)).toEqual([
      "Customers",
      "Tickets",
      "Conversations",
    ]);
  });

  it("shows only the SUPPORT label with just the Tickets Module", async () => {
    renderSidebar(["/tickets", "/conversations"]);

    expect(await screen.findByText("SUPPORT")).toBeTruthy();
    expect(screen.queryByText("BUSINESS")).toBeNull();
  });

  it("lists Overview, Business, Support and Manage in order, with their renamed pages", async () => {
    renderSidebar([
      "/dashboard", "/dashboard/ai-insights", "/customer-profiles", "/orders", "/orders/stock", "/transactions", "/delivery",
      "/refund-requests", "/tickets", "/conversations", "/approvals", "/settings/orders",
    ]);

    await screen.findByText("OVERVIEW");
    const labels = ["OVERVIEW", "BUSINESS", "SUPPORT", "MANAGE"].map((label) => screen.getByText(label));
    labels.slice(1).forEach((label, i) => expect(labels[i].compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Summary", "/dashboard"],
      ["AI insights", "/dashboard/ai-insights"],
      ["Customers", "/customer-profiles"],
      ["Orders", "/orders"],
      ["Products", "/orders/stock"],
      ["Transactions", "/transactions"],
      ["Delivery", "/delivery"],
      ["Refund requests", "/refund-requests"],
      ["Tickets", "/tickets"],
      ["Conversations", "/conversations"],
      ["Approvals", "/approvals"],
      ["Settings", "/settings/orders"],
    ]);
  });

  it("highlights only Products on its own page, not Orders", async () => {
    path.current = "/orders/stock";
    renderSidebar(["/orders", "/orders/stock"]);

    const stock = await screen.findByRole("link", { name: "Products" });
    expect(stock.closest("[data-active=true]")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Orders" }).closest("[data-active=true]")).toBeNull();
  });

  it("highlights Transactions on a transaction's own page", async () => {
    path.current = "/transactions/txn_2627632f";
    renderSidebar(["/orders", "/transactions"]);

    const transactions = await screen.findByRole("link", { name: "Transactions" });
    expect(transactions.closest("[data-active=true]")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Orders" }).closest("[data-active=true]")).toBeNull();
  });

  it("hides Products and the BUSINESS label when no Business page is permitted", async () => {
    renderSidebar(["/tickets"]);
    await screen.findByRole("link", { name: "Tickets" });

    expect(screen.queryByText("Products")).toBeNull();
    expect(screen.queryByText("BUSINESS")).toBeNull();
  });

  it("links the Summary only for Staff who hold the Dashboard Module", async () => {
    const { unmount } = renderSidebar(["/dashboard", "/customer-profiles"]);

    expect((await screen.findByRole("link", { name: "Summary" })).getAttribute("href")).toBe("/dashboard");
    expect(screen.queryByText("AI insights")).toBeNull();
    unmount();

    renderSidebar(["/customer-profiles"]);
    await screen.findByRole("link", { name: "Customers" });

    expect(screen.queryByText("Summary")).toBeNull();
  });

  it("lists AI Insights under Summary when permitted, and highlights only it on its own page", async () => {
    path.current = "/dashboard/ai-insights";
    renderSidebar(["/dashboard", "/dashboard/ai-insights", "/customer-profiles"]);

    const insights = await screen.findByRole("link", { name: "AI insights" });
    expect(insights.getAttribute("href")).toBe("/dashboard/ai-insights");
    expect(pageLinks().map((link) => link.textContent).slice(0, 2)).toEqual(["Summary", "AI insights"]);
    expect(insights.closest("[data-active=true]")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Summary" }).closest("[data-active=true]")).toBeNull();
  });

  it("links Orders, Transactions and Delivery only for the Modules the Staff member holds", async () => {
    renderSidebar(["/orders", "/delivery"]);

    expect((await screen.findByRole("link", { name: "Orders" })).getAttribute("href")).toBe("/orders");
    expect(screen.getByRole("link", { name: "Delivery" }).getAttribute("href")).toBe("/delivery");
    expect(screen.queryByText("Transactions")).toBeNull();
  });

  it("links Refund requests only for Staff holding the Returns Module", async () => {
    renderSidebar(["/refund-requests"]);

    expect((await screen.findByRole("link", { name: "Refund requests" })).getAttribute("href")).toBe("/refund-requests");
    cleanup();
    renderSidebar(["/customer-profiles"]);
    await screen.findByRole("link", { name: "Customers" });

    expect(screen.queryByText("Refund requests")).toBeNull();
  });

  it("hides Orders, Transactions and Delivery entirely, not even dimmed, without their Modules", async () => {
    renderSidebar(["/customer-profiles"]);
    await screen.findByRole("link", { name: "Customers" });

    for (const name of ["Orders", "Transactions", "Delivery"]) expect(screen.queryByText(name)).toBeNull();
  });

  it("never shows a Feedback item: Feedback lives in AI insights and each customer's profile", async () => {
    renderSidebar(["/customer-profiles", "/feedback"]);
    await screen.findByRole("link", { name: "Customers" });

    expect(screen.queryByRole("link", { name: "Feedback" })).toBeNull();
  });

  it("hides Feedback entirely, not even dimmed, without the Feedback Module", async () => {
    renderSidebar(["/customer-profiles", "/tickets", "/conversations"]);
    await screen.findByRole("link", { name: "Tickets" });

    expect(screen.queryByText("Feedback")).toBeNull();
  });

  it("never shows Email Campaigns, even when a stale Marketing page is permitted", async () => {
    renderSidebar(["/customer-profiles", "/email-campaigns"]);
    await screen.findByRole("link", { name: "Customers" });

    expect(screen.queryByText("Email Campaigns")).toBeNull();
  });
});

describe("the Manage label", () => {
  it("shows Settings under Manage, opening the shop's rules, for a Manager holding Management", async () => {
    renderSidebar(["/settings/orders"]);

    expect(await screen.findByText("MANAGE")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings/orders");
  });

  it("shows everyone else Settings for their own Email notifications, but never Approvals", async () => {
    renderSidebar(["/orders"]);
    await screen.findByText("Ada Okafor");

    expect(screen.getByText("MANAGE")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings/email-notifications");
    expect(screen.queryByRole("link", { name: "Approvals" })).toBeNull();
  });

  it("highlights Settings on any of its tabs", async () => {
    path.current = "/settings/email-notifications";
    renderSidebar(["/orders"]);
    await screen.findByText("Ada Okafor");

    expect(screen.getByRole("link", { name: "Settings" }).closest("[data-active]")?.getAttribute("data-active")).toBe("true");
  });
});
