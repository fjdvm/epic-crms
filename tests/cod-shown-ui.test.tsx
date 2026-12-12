// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/management/settings-actions", () => ({ changeAutomaticChecks: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/settings/orders" }));

import TransactionsLoading from "@/app/(app)/transactions/loading";
import { METHOD_LABELS } from "@/features/dashboard/breakdown-headlines";
import { NeedsAttention } from "@/features/dashboard/needs-attention";
import { AutomaticChecksForm } from "@/features/management/automatic-checks-form";
import { DELIVERY_FILTERS } from "@/features/orders/delivery-filters";
import { REASON_CHOICES } from "@/features/orders/failed-delivery";
import { RULES } from "@/features/orders/fulfilment-layout";
import { TransactionsView } from "@/features/orders/payment-queue";
import { MONEY_CARDS, PAYMENTS_SUBTITLE } from "@/features/orders/payments-layout";
import { DEFAULT_AUTOMATIC_CHECKS } from "@/features/settings/automatic-checks";

// Cash on Delivery is back (owner's decision, 2026-12-08): its cards, rows, filters, flags and settings show again.
afterEach(cleanup);

const now = new Date("2026-10-25T12:00:00Z");

describe("Transactions with Cash on Delivery", () => {
  it("has the COD payments card and a subtitle naming Cash on Delivery", () => {
    expect(MONEY_CARDS).toEqual(["Balance from Payment Gateway", "Online payments", "COD payments", "Total payments"]);
    expect(PAYMENTS_SUBTITLE).toMatch(/Cash on Delivery/);
    render(<TransactionsView />);
    expect(screen.getAllByText(/COD payments/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Online payments/).length).toBeGreaterThan(0);
  });

  it("shows the same cards at once while the page loads", () => {
    render(<TransactionsLoading />);
    expect(screen.getByText("COD payments")).toBeTruthy();
    expect(screen.getByText("Online payments")).toBeTruthy();
  });
});

describe("the dashboard with Cash on Delivery", () => {
  it("shows the COD to collect row", () => {
    render(<NeedsAttention attention={{ codToCollect: { ok: true, count: 3, oldest: now, centavos: 1_250_000 }, ordersToPack: { ok: true, count: 1, oldest: now } }} now={now} />);
    expect(screen.getByText("COD to collect")).toBeTruthy();
    expect(screen.getByText("Orders to pack")).toBeTruthy();
  });

  it("names Cash on Delivery in How customers pay", () => {
    expect(Object.keys(METHOD_LABELS)).toEqual(["qrph", "gcash", "maya", "bank-transfer", "cash-on-delivery"]);
  });
});

describe("Orders and Delivery with Cash on Delivery", () => {
  it("offer the Cash to record filter, the refused-COD reason and the COD move", () => {
    const flags = DELIVERY_FILTERS.find((f) => f.key === "flags");
    expect(flags?.options?.map((o) => o.label)).toEqual(["Failed delivery open", "Cash to record"]);
    expect(REASON_CHOICES).toContain("Refused to pay COD");
    expect(JSON.stringify(RULES)).toMatch(/Cash on Delivery/);
  });
});

describe("Commerce Settings with Cash on Delivery", () => {
  it("shows the Cash on delivery flags", () => {
    render(<AutomaticChecksForm initial={DEFAULT_AUTOMATIC_CHECKS} />);
    expect(screen.getByText("Cash on delivery flags")).toBeTruthy();
    expect(screen.getByText("Returns")).toBeTruthy();
  });
});
