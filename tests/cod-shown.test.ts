import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { getCustomerOrders } from "@/features/customer-profiles/orders";
import { paymentAndReceivingIn } from "@/features/dashboard/breakdowns";
import { loadDelivery } from "@/features/orders/delivery-detail";
import { loadFulfilmentBoard } from "@/features/orders/fulfilment";
import { loadOrder, loadOrders } from "@/features/orders/orders";
import { COD_ENABLED, isHiddenPayment, shownOrdersSql } from "@/features/orders/payment-methods";

import { startTestDatabase, type TestDatabase } from "./ticket-database";

// Cash on Delivery is back (owner's decision, 2026-12-08): CREOMS shows COD Orders everywhere again.
let db: TestDatabase;
const now = new Date("2026-10-25T07:00:00Z");

beforeAll(async () => { db = await startTestDatabase(); }, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate failed_deliveries, order_returns, order_delivery_addresses, order_lines, orders, customers restart identity cascade`;
  await db.sql`insert into customers (id, full_name, first_name, email) values ('c1', 'Maria Santos', 'Maria', 'maria@example.com')`;
});

async function order(status: string, payment: string) {
  const [row] = await db.sql<{ id: number }[]>`
    insert into orders (customer_id, status, fulfillment_method, payment_method, subtotal_in_centavos, created_at)
    values ('c1', ${status}, 'delivery', ${payment}, 100000, ${new Date("2026-10-24T00:00:00Z")}) returning id`;
  await db.sql`insert into order_lines (order_id, product_name, quantity, price_in_centavos) values (${row.id}, 'Halaya', 1, 100000)`;
  return row.id;
}

describe("the switch", () => {
  it("is on, and hides no payment method", () => {
    expect(COD_ENABLED).toBe(true);
    expect(isHiddenPayment("cash-on-delivery")).toBe(false);
    expect(isHiddenPayment("gcash")).toBe(false);
    expect(shownOrdersSql("o")).toBe("true");
  });
});

describe("Cash on Delivery Orders are shown", () => {
  it("in the Orders list, its counts, and on their own page", async () => {
    const cod = await order("placed", "cash-on-delivery");
    const online = await order("paid", "gcash");

    const result = await loadOrders(() => db.sql, {});
    if (!result.ok) throw new Error("expected the Orders to load");
    expect(result.list.rows.map((r) => r.id).sort()).toEqual([cod, online].sort());
    expect(result.list.counts).toMatchObject({ all: 2 });

    expect(await loadOrder(() => db.sql, cod)).toMatchObject({ ok: true, order: { id: cod } });
  });

  it("on the Orders board and Delivery", async () => {
    const cod = await order("dispatched", "cash-on-delivery");
    const online = await order("dispatched", "maya");

    const board = await loadFulfilmentBoard(() => db.sql, { now });
    if (!board.ok) throw new Error("expected the board to load");
    expect(board.board.orders.map((o) => o.id).sort()).toEqual([cod, online].sort());

    expect(await loadDelivery(db.sql, cod, true)).toMatchObject({ id: cod });
  });

  it("on the Customer's profile", async () => {
    const cod = await order("delivered", "cash-on-delivery");
    const online = await order("delivered", "bank-transfer");

    expect((await getCustomerOrders(db.sql, "c1")).map((o) => o.id).sort()).toEqual([cod, online].sort());
  });

  it("in How customers pay", async () => {
    await order("delivered", "cash-on-delivery");
    await order("delivered", "gcash");

    const { payment } = await paymentAndReceivingIn(db.sql, { start: new Date("2026-10-01T00:00:00Z"), end: now });
    expect(payment.map((p) => p.method).sort()).toEqual(["cash-on-delivery", "gcash"]);
  });
});
