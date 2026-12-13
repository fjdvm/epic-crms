import { describe, expect, it } from "vitest";

import { cancellationRefundRows, type CancelRefundFact, type CancelRequestFact, type PaidOrderFact } from "@/features/returns/cancellation-refunds";

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 13, 1, minutes));
const order = (orderId: number, status = "dispatched", cancelReason: string | null = null): PaidOrderFact => ({
  orderId, status, cancelReason, paid: 35500, at: at(0),
  customer: { id: `c${orderId}`, name: "Ana Cruz", deleted: false },
  items: [{ orderLineId: 1, product: "Ube Jam", size: "250 g", quantity: 2, price: 17750 }],
});
const request = (orderId: number, state: CancelRequestFact["state"], dispatched = true, minutes = 5): CancelRequestFact =>
  ({ orderId, state, dispatched, reason: "Courier problem: rider cancelled twice", at: at(minutes) });
const refund = (orderId: number, status: string, dispatched = true): CancelRefundFact =>
  ({ orderId, status, dispatched, amount: 30000, at: at(30) });

describe("a paid Order's cancellation as a refund request", () => {
  it("shows under Pending as soon as someone asks, waiting for a Manager", () => {
    const [row] = cancellationRefundRows([order(1)], [request(1, "waiting")], []);
    expect(row).toMatchObject({
      id: -1, number: "Order #1", orderId: 1, status: "requested", kind: "cancelled-delivery", href: "/orders/1",
      reason: "Courier problem: rider cancelled twice", reasonLabel: "Courier problem", statusLabel: "Waiting for a Manager", amount: 35500,
    });
  });

  it("stays Pending once approved until the refund is sent, then moves to Refunded with the refunded amount", () => {
    expect(cancellationRefundRows([order(1)], [request(1, "approved")], [])[0]).toMatchObject({ status: "approved", statusLabel: "Refund pending" });
    expect(cancellationRefundRows([order(1, "cancelled")], [request(1, "cancelled")], [refund(1, "pending")])[0]).toMatchObject({ status: "approved", statusLabel: "Refund pending" });
    expect(cancellationRefundRows([order(1, "cancelled")], [request(1, "cancelled")], [refund(1, "failed")])[0]).toMatchObject({ status: "approved", statusLabel: "Refund failed" });
    expect(cancellationRefundRows([order(1, "cancelled")], [request(1, "cancelled")], [refund(1, "succeeded")])[0]).toMatchObject({ status: "refunded", amount: 30000 });
  });

  it("reads Rejected when a Manager declined the cancellation", () => {
    expect(cancellationRefundRows([order(1)], [request(1, "declined")], [])[0]).toMatchObject({ status: "declined", statusLabel: "Cancellation declined" });
  });

  it("follows the latest request, and names a cancellation before dispatch a cancelled Order", () => {
    const [row] = cancellationRefundRows([order(2, "paid")], [request(2, "declined", false, 1), request(2, "waiting", false, 9)], []);
    expect(row).toMatchObject({ status: "requested", kind: "cancelled-order" });
  });

  it("a Manager's own cancellation with no request still shows, from its refund or the cancelled Order", () => {
    const [fromRefund] = cancellationRefundRows([order(3, "cancelled", "Payment problem")], [], [refund(3, "pending", false)]);
    expect(fromRefund).toMatchObject({ status: "approved", kind: "cancelled-order", reason: "Payment problem", reasonLabel: "Payment problem" });
    expect(cancellationRefundRows([order(4, "cancelled")], [], [])[0]).toMatchObject({ status: "approved", orderId: 4 });
  });

  it("an Order with no cancellation is not a refund request", () => {
    expect(cancellationRefundRows([order(5)], [], [])).toEqual([]);
  });
});
