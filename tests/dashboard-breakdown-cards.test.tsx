// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BestSellersCard, BestSellersSkeleton, BuyersCard, BuyersSkeleton, PaymentCard, PaymentSkeleton,
} from "@/features/dashboard/breakdown-cards";
import { bestSellersHeadline, buyersHeadline, paymentHeadline } from "@/features/dashboard/breakdown-headlines";
// Cash on Delivery is hidden in CREOMS (2026-12-06); these tests cover its kept code, switched on.
vi.mock("@/features/orders/payment-methods", async (original) => ({
  ...(await original<typeof import("@/features/orders/payment-methods")>()),
  COD_ENABLED: true, isHiddenPayment: () => false, shownOrdersSql: () => "true",
}));


afterEach(cleanup);

const product = (productName: string, sales: number, units: number, share: number | null) => ({
  productName, sales, units, share,
});
const pesos = (centavos: number) => `₱${(centavos / 100).toLocaleString("en-PH")}`;

describe("the breakdown headlines", () => {
  it("names the product leading Sales", () => {
    expect(bestSellersHeadline([product("Ube Halaya", 60_000, 6, 0.6)])).toBe("Ube Halaya leads with 60% of Sales");
  });

  it("falls back to a neutral title with no share to quote", () => {
    expect(bestSellersHeadline([])).toBe("Best-selling products");
    expect(bestSellersHeadline([product("Ube Halaya", 0, 1, null)])).toBe("Best-selling products");
  });

  it("says Returning Buyers grew every month only when finished months show it", () => {
    const month = (label: string, returning: number, soFar = false) => ({ label, soFar, new: 1, returning, share: null });
    const rising = [month("2026-05", 1), month("2026-06", 1), month("2026-07", 2), month("2026-08", 3), month("2026-09", 4), month("2026-10", 0, true)];
    expect(buyersHeadline(rising)).toBe("Returning Buyers have grown every month since June");
    expect(buyersHeadline([month("2026-08", 3), month("2026-09", 2), month("2026-10", 0, true)])).toBe("New vs returning Buyers");
  });

  it("names the payment method most Orders use, else stays neutral", () => {
    const pay = (method: string, orders: number) => ({ method, orders, sales: 0 });
    expect(paymentHeadline([pay("gcash", 3), pay("cash-on-delivery", 1)])).toBe("Most Orders are paid by GCash");
    expect(paymentHeadline([pay("gcash", 1), pay("cash-on-delivery", 3)])).toBe("Most Orders are Cash on Delivery");
    expect(paymentHeadline([pay("gcash", 2), pay("cash-on-delivery", 2)])).toBe("How customers pay");
    expect(paymentHeadline([])).toBe("How customers pay");
  });
});

describe("the Best sellers card", () => {
  it("shows each product with its share and units sold", () => {
    render(
      <BestSellersCard
        widget={{ ok: true, products: [product("Ube Halaya", 60_000, 6, 0.6), product("Leche Flan", 30_000, 3, 0.3)], remainder: { sales: 10_000, share: 0.1 } }}
        format={pesos}
      />,
    );

    expect(screen.getByText("Ube Halaya")).toBeTruthy();
    expect(screen.getByText("60%")).toBeTruthy();
    expect(screen.getByText("6 sold · ₱600")).toBeTruthy();
    expect(screen.getByText("Leche Flan")).toBeTruthy();
    expect(screen.getByText("Other products and Delivery fees")).toBeTruthy();
    expect(screen.getByText("10%")).toBeTruthy();
  });

  it("says there are no Orders in an empty period", () => {
    render(<BestSellersCard widget={{ ok: true, products: [], remainder: { sales: 0, share: null } }} format={pesos} />);

    expect(screen.getByText("No Orders in this period")).toBeTruthy();
  });

  it("shows Couldn't load in its own card", () => {
    render(<BestSellersCard widget={{ ok: false }} format={pesos} />);

    expect(screen.getByText("Couldn't load")).toBeTruthy();
  });

  it("has its own skeleton", () => {
    render(<BestSellersSkeleton />);
    expect(screen.getByRole("status", { name: "Loading Best sellers" })).toBeTruthy();
  });
});

describe("the New vs returning Buyers card", () => {
  const months = [
    { label: "2026-09", soFar: false, new: 3, returning: 1, share: 0.25 },
    { label: "2026-10", soFar: true, new: 0, returning: 0, share: null },
  ];

  it("shows the monthly split and the returning share", () => {
    render(<BuyersCard widget={{ ok: true, months }} />);

    expect(screen.getByText("Sep")).toBeTruthy();
    expect(screen.getByText("3 new · 1 returning")).toBeTruthy();
    expect(screen.getByText("25% returning")).toBeTruthy();
    expect(screen.getByText("Last six months · Orders counted in Sales · new = first-time Buyer")).toBeTruthy();
  });

  it("says there are no Orders when there are no Buyers", () => {
    render(<BuyersCard widget={{ ok: true, months: [] }} />);
    expect(screen.getByText("No Orders in this period")).toBeTruthy();
  });

  it("shows Couldn't load in its own card", () => {
    render(<BuyersCard widget={{ ok: false }} />);
    expect(screen.getByText("Couldn't load")).toBeTruthy();
  });

  it("has its own skeleton", () => {
    render(<BuyersSkeleton />);
    expect(screen.getByRole("status", { name: "Loading New vs returning Buyers" })).toBeTruthy();
  });
});

describe("the How customers pay card", () => {
  it("shows all four payment methods as shares of every counted Order", () => {
    render(
      <PaymentCard
        widget={{
          ok: true,
          payment: [{ method: "cash-on-delivery", orders: 1, sales: 100 }, { method: "gcash", orders: 5, sales: 500 }, { method: "maya", orders: 4, sales: 400 }],
        }}
      />,
    );

    expect(screen.getByText("Orders counted in Sales")).toBeTruthy();
    for (const [label, share] of [["GCash", "50%"], ["Maya", "40%"], ["Bank transfer", "0%"], ["Cash on Delivery", "10%"]]) {
      expect(screen.getByText(label).parentElement!.textContent).toBe(`${label}${share}`);
    }
    expect(screen.getByText("4 Orders")).toBeTruthy();
  });

  it("says there are no Orders in an empty period", () => {
    render(<PaymentCard widget={{ ok: true, payment: [] }} />);
    expect(screen.getByText("No Orders in this period")).toBeTruthy();
  });

  it("shows Couldn't load in its own card", () => {
    render(<PaymentCard widget={{ ok: false }} />);
    expect(screen.getByText("Couldn't load")).toBeTruthy();
  });

  it("has its own skeleton", () => {
    render(<PaymentSkeleton />);
    expect(screen.getByRole("status", { name: "Loading How customers pay" })).toBeTruthy();
  });
});
