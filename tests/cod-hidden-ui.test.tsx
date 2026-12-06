// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/management/settings-actions", () => ({ changeAutomaticChecks: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/management/commerce-settings" }));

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

// Cash on Delivery is hidden, not retired (owner's decision, 2026-12-06): no COD card, row, filter, flag or setting shows.
afterEach(cleanup);

const now = new Date("2026-10-25T12:00:00Z");

describe("Transactions without Cash on Delivery", () => {
  it("has three money cards, no COD explainer and a subtitle without COD", () => {
    expect(MONEY_CARDS).toEqual(["Top up", "Online payments", "Balance"]);
    expect(PAYMENTS_SUBTITLE).not.toMatch(/Cash on Delivery/i);
    render(<TransactionsView />);
    expect(screen.queryByText(/COD payments/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Cash on delivery" })).toBeNull();
    expect(screen.getByText(/Online payments/)).toBeTruthy();
  });

  it("shows the same three cards at once while the page loads", () => {
    render(<TransactionsLoading />);
    expect(screen.queryByText("COD payments")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Cash on delivery" })).toBeNull();
    expect(screen.getByText("Online payments")).toBeTruthy();
  });
});

describe("the dashboard without Cash on Delivery", () => {
  it("never shows a COD to collect row", () => {
    render(<NeedsAttention attention={{ codToCollect: { ok: true, count: 3, oldest: now, centavos: 1_250_000 }, ordersToPack: { ok: true, count: 1, oldest: now } }} now={now} />);
    expect(screen.queryByText("COD to collect")).toBeNull();
    expect(screen.getByText("Orders to pack")).toBeTruthy();
  });

  it("names no Cash on Delivery row in How customers pay", () => {
    expect(Object.keys(METHOD_LABELS)).toEqual(["gcash", "maya", "bank-transfer"]);
  });
});

describe("Orders and Delivery without Cash on Delivery", () => {
  it("offer no Cash to record filter, no refused-COD reason and no COD move", () => {
    const flags = DELIVERY_FILTERS.find((f) => f.key === "flags");
    expect(flags?.options?.map((o) => o.label)).toEqual(["Failed delivery open"]);
    expect(REASON_CHOICES).not.toContain("Refused to pay COD");
    expect(JSON.stringify(RULES)).not.toMatch(/Cash on Delivery/);
  });
});

describe("Commerce Settings without Cash on Delivery", () => {
  it("hides the Cash on delivery flags", () => {
    render(<AutomaticChecksForm initial={DEFAULT_AUTOMATIC_CHECKS} />);
    expect(screen.queryByText("Cash on delivery flags")).toBeNull();
    expect(screen.getByText("Returns")).toBeTruthy();
  });
});
