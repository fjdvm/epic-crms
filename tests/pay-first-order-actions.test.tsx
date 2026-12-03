// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OrdersActions } from "@/features/orders/orders-actions";
import type { OrderDetail } from "@/features/orders/orders";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/orders/actions", () => ({ quoteDeliveryFee: vi.fn(), cancelOrder: vi.fn(), rejectOrder: vi.fn() }));
vi.mock("@/features/orders/cod-actions", () => ({ recordAskGcashFirst: vi.fn() }));

afterEach(cleanup);

// Pay first: the Customer's checkout fixed the fee and total, and Xendit's page is open.
const order = {
  id: 2001, status: "confirmed", fulfillmentMethod: "delivery", deliveryFee: 13600, subtotal: 21900, discount: 0, paidBy: null,
  onlinePayment: { status: "PENDING", amount: 35500, paidAt: null, channel: null, needsManagerReview: false },
  customer: { id: "c1", name: "Jane Cruz" }, lines: [], address: null,
} as unknown as OrderDetail;

describe("an online Order that pays first", () => {
  it("shows it is waiting for Xendit, with no Confirm, Quote or Reject", () => {
    render(<OrdersActions order={order} role="manager" />);
    expect(screen.getByRole("note", { name: "Waiting for Xendit payment" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Reject/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeTruthy();
  });

  it("says nothing once Xendit marked it paid", () => {
    render(<OrdersActions order={{ ...order, status: "paid", paidBy: { id: "xendit", name: "Xendit", at: new Date() } } as OrderDetail} />);
    expect(screen.queryByRole("note", { name: "Waiting for Xendit payment" })).toBeNull();
  });
});
