// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { Settings } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { commerceSettingsItem } from "@/components/layout/sidebar-nav";

const listPaymentAccounts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/portal/staff", () => ({ requireManagement: async () => ({ id: "m1" }) }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => ({}) }));
vi.mock("@/features/management/payment-accounts", () => ({ listPaymentAccounts, listDisabledMethods: listPaymentAccounts }));
vi.mock("@/features/management/free-delivery-threshold", () => ({ loadFreeDeliveryThreshold: async () => 150000 }));
vi.mock("@/features/management/senior-pwd-discount", () => ({ loadSeniorPwdDiscount: async () => null }));
vi.mock("@/features/management/payment-window", () => ({ loadPaymentWindow: async () => 24 }));
vi.mock("@/features/tickets/service-level-store", () => ({ currentTargets: async () => null }));
vi.mock("@/features/settings/automatic-checks", () => ({ loadAutomaticChecks: async () => null }));
vi.mock("@/features/management/free-delivery-form", () => ({ FreeDeliveryForm: () => <section aria-label="Free delivery threshold" /> }));
vi.mock("@/features/management/senior-pwd-discount-form", () => ({ SeniorPwdDiscountForm: () => <section aria-label="Senior/PWD discount" /> }));
vi.mock("@/features/management/payment-window-form", () => ({ PaymentWindowForm: () => <section aria-label="Payment window" /> }));
vi.mock("@/features/management/service-levels-form", () => ({ ServiceLevelsForm: () => <section aria-label="Service levels" /> }));
vi.mock("@/features/management/automatic-checks-form", () => ({ AutomaticChecksForm: () => <section aria-label="Automatic checks" /> }));
vi.mock("@/features/management/working-hours-form", () => ({ WorkingHoursForm: () => <section aria-label="Working hours" /> }));
vi.mock("@/features/management/holidays-card", () => ({ HolidaysCard: () => <section aria-label="Holidays" /> }));
vi.mock("@/features/management/working-hours", () => ({ ensureHolidays: async () => {}, loadWorkingHours: async () => null, loadHolidays: async () => [] }));

import CommerceSettingsPage from "@/app/(app)/management/commerce-settings/page";

afterEach(cleanup);

describe("the Settings page", () => {
  it("hides the Payment accounts and method switches (Customers pay through Xendit), without reading them", async () => {
    render(await CommerceSettingsPage());

    expect(screen.queryByText("Payment accounts")).toBeNull();
    expect(screen.queryByText("Methods offered to customers")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Payments" })).toBeNull();
    expect(screen.queryByText(/payment accounts/i)).toBeNull();
    expect(listPaymentAccounts).not.toHaveBeenCalled();
  });

  it("groups the cards as Orders, Discounts and tickets, then Checks and alerts", async () => {
    render(await CommerceSettingsPage());

    const groups = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(groups).toEqual(["Orders", "Discounts and tickets", "Working hours and AI replies", "Checks and alerts"]);
    const cardsIn = (name: string) =>
      within(screen.getByRole("group", { name })).getAllByRole("region").map((r) => r.getAttribute("aria-label"));
    expect(cardsIn("Orders")).toEqual(["Free delivery threshold", "Payment window"]);
    expect(cardsIn("Discounts and tickets")).toEqual(["Senior/PWD discount", "Service levels"]);
    expect(cardsIn("Working hours and AI replies")).toEqual(["Working hours", "Holidays"]);
    expect(cardsIn("Checks and alerts")).toEqual(["Automatic checks"]);
  });
});

describe("the Settings sidebar item", () => {
  it("uses the settings (gear) icon", () => {
    expect(commerceSettingsItem.icon).toBe(Settings);
  });
});
