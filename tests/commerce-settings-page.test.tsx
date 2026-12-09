// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { Settings } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { commerceSettingsItem } from "@/components/layout/sidebar-nav";
import { StaffProvider } from "@/components/layout/staff-context";

const listPaymentAccounts = vi.hoisted(() => vi.fn());
const path = vi.hoisted(() => ({ current: "/settings/orders" }));
const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: () => path.current, redirect }));
vi.mock("@/lib/portal/staff", () => ({
  requireManagement: async () => ({ id: "m1" }),
  getShell: async () => ({ staff: { id: "s1", role: "Staff / Employee" }, permittedPages: ["/orders"] }),
}));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => ({}) }));
vi.mock("@/features/management/payment-accounts", () => ({ listPaymentAccounts, listDisabledMethods: listPaymentAccounts }));
vi.mock("@/features/management/free-delivery-threshold", () => ({ loadFreeDeliveryThreshold: async () => 150000 }));
vi.mock("@/features/management/payment-window", () => ({ loadPaymentWindow: async () => 24 }));
vi.mock("@/features/management/cart-limit", () => ({ loadCartLimit: async () => 10 }));
vi.mock("@/features/management/cart-limit-form", () => ({ CartLimitForm: () => <section aria-label="Cart limit" /> }));
vi.mock("@/features/tickets/service-level-store", () => ({ currentTargets: async () => null }));
vi.mock("@/features/settings/automatic-checks", () => ({ loadAutomaticChecks: async () => null }));
vi.mock("@/features/management/free-delivery-form", () => ({ FreeDeliveryForm: () => <section aria-label="Free delivery threshold" /> }));
vi.mock("@/features/management/payment-window-form", () => ({ PaymentWindowForm: () => <section aria-label="Payment window" /> }));
vi.mock("@/features/management/service-levels-form", () => ({ ServiceLevelsForm: () => <section aria-label="Service levels" /> }));
vi.mock("@/features/management/automatic-checks-form", () => ({ AutomaticChecksForm: () => <section aria-label="Automatic checks" /> }));
vi.mock("@/features/management/working-hours-form", () => ({ WorkingHoursForm: () => <section aria-label="Working hours" /> }));
vi.mock("@/features/management/holidays-card", () => ({ HolidaysCard: () => <section aria-label="Holidays" /> }));
vi.mock("@/features/management/working-hours", () => ({ ensureHolidays: async () => {}, loadWorkingHours: async () => null, loadHolidays: async () => [] }));

import SettingsPage from "@/app/(app)/settings/page";
import OrderSettingsPage from "@/app/(app)/settings/orders/page";
import TicketSettingsPage from "@/app/(app)/settings/tickets/page";
import WorkingHoursSettingsPage from "@/app/(app)/settings/working-hours/page";
import AutomaticChecksSettingsPage from "@/app/(app)/settings/automatic-checks/page";
import OrdersLoading from "@/app/(app)/settings/orders/loading";
import TicketsLoading from "@/app/(app)/settings/tickets/loading";
import WorkingHoursLoading from "@/app/(app)/settings/working-hours/loading";
import AutomaticChecksLoading from "@/app/(app)/settings/automatic-checks/loading";
import EmailLoading from "@/app/(app)/settings/email-notifications/loading";
import { SettingsFrame } from "@/features/settings/settings-frame";
import { settingsLanding } from "@/features/settings/settings-tabs";

afterEach(() => { cleanup(); path.current = "/settings/orders"; });

const MANAGER = ["/orders", "/settings/orders"];
const frame = (pages: string[]) => render(
  <StaffProvider staff={{ id: "s1", name: "Ana", username: "ana", email: "", role: "Staff / Employee" }} permittedPages={pages}>
    <SettingsFrame><p>Body</p></SettingsFrame>
  </StaffProvider>,
);
const tabs = () => within(screen.getByRole("navigation", { name: "Settings" })).getAllByRole("link")
  .map((l) => [l.textContent, l.getAttribute("href")]);

describe("the Settings frame", () => {
  it("lists the shop's rules, then the person's own Email notifications, for a Manager holding Management", () => {
    frame(MANAGER);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    expect(tabs()).toEqual([
      ["Orders", "/settings/orders"], ["Tickets", "/settings/tickets"], ["Working hours", "/settings/working-hours"],
      ["Automatic checks", "/settings/automatic-checks"], ["Reports", "/settings/reports"], ["Email notifications", "/settings/email-notifications"],
    ]);
    expect(screen.getByRole("link", { name: "Orders" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByText("Body")).toBeTruthy();
  });

  it("shows Staff only their Email notifications", () => {
    path.current = "/settings/email-notifications";
    frame(["/orders", "/tickets"]);
    expect(tabs()).toEqual([["Email notifications", "/settings/email-notifications"]]);
    expect(screen.queryByText("Shop")).toBeNull();
    expect(screen.getByRole("link", { name: "Email notifications" }).getAttribute("aria-current")).toBe("page");
  });

  it("opens on Orders for a Manager and on Email notifications for everyone else", async () => {
    expect(settingsLanding(MANAGER)).toBe("/settings/orders");
    expect(settingsLanding(["/orders"])).toBe("/settings/email-notifications");
    await SettingsPage();
    expect(redirect).toHaveBeenCalledWith("/settings/email-notifications");
  });
});

describe("the shop's Settings tabs", () => {
  // The setting cards (named by aria-label) inside the tab's own section (named by its heading).
  const cards = () => screen.getAllByRole("region").map((r) => r.getAttribute("aria-label")).filter(Boolean);

  it("Orders holds the Free delivery threshold, the Payment window and the Cart limit, with no Payment accounts (Customers pay through Xendit)", async () => {
    render(await OrderSettingsPage());
    expect(screen.getByRole("heading", { level: 2, name: "Orders" })).toBeTruthy();
    expect(cards()).toEqual(["Free delivery threshold", "Payment window", "Cart limit"]);
    expect(screen.queryByText(/payment accounts/i)).toBeNull();
    expect(listPaymentAccounts).not.toHaveBeenCalled();
  });

  it("Tickets, Working hours and Automatic checks each hold their own cards", async () => {
    render(await TicketSettingsPage());
    expect(cards()).toEqual(["Service levels"]);
    cleanup();
    render(await WorkingHoursSettingsPage());
    expect(cards()).toEqual(["Working hours", "Holidays"]);
    cleanup();
    render(await AutomaticChecksSettingsPage());
    expect(cards()).toEqual(["Automatic checks"]);
  });

  it("shows each tab's skeleton at once, under its heading", () => {
    for (const [Loading, name, count] of [[OrdersLoading, "Orders", 2], [TicketsLoading, "Tickets", 1],
      [WorkingHoursLoading, "Working hours", 2], [AutomaticChecksLoading, "Automatic checks", 1]] as const) {
      render(<Loading />);
      expect(screen.getByRole("status", { name: `Loading ${name}` })).toBeTruthy();
      expect(screen.getByRole("heading", { name })).toBeTruthy();
      expect(screen.getAllByTestId("settings-card-skeleton")).toHaveLength(count);
      cleanup();
    }
    render(<EmailLoading />);
    expect(screen.getByRole("status", { name: "Loading Email notifications" })).toBeTruthy();
  });
});

describe("the Settings sidebar item", () => {
  it("uses the settings (gear) icon, shows for everyone and lands on the right tab", () => {
    expect(commerceSettingsItem.icon).toBe(Settings);
    expect(commerceSettingsItem.everyone).toBe(true);
    expect(commerceSettingsItem.landing!(MANAGER)).toBe("/settings/orders");
    expect(commerceSettingsItem.landing!(["/tickets"])).toBe("/settings/email-notifications");
  });
});
