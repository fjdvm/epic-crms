import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { getCustomerOrders } from "@/features/customer-profiles/orders";
import { loadAttention } from "@/features/dashboard/attention";
import { paymentAndReceivingIn } from "@/features/dashboard/breakdowns";
import { loadDelivery } from "@/features/orders/delivery-detail";
import { loadFulfilmentBoard } from "@/features/orders/fulfilment";
import { loadOrder, loadOrders } from "@/features/orders/orders";
import { COD_ENABLED, isHiddenPayment, shownOrdersSql } from "@/features/orders/payment-methods";

import { startTestDatabase, type TestDatabase } from "./ticket-database";

// Cash on Delivery is hidden, not retired (owner's decision, 2026-12-06): CREOMS shows no COD Order anywhere.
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
  it("is off, and hides only Cash on Delivery", () => {
    expect(COD_ENABLED).toBe(false);
    expect(isHiddenPayment("cash-on-delivery")).toBe(true);
    expect(isHiddenPayment("gcash")).toBe(false);
    expect(shownOrdersSql("o")).toBe("o.payment_method <> 'cash-on-delivery'");
  });
});

describe("Cash on Delivery Orders are hidden", () => {
  it("from the Orders list, its tabs and counts, and their own page", async () => {
    const cod = await order("placed", "cash-on-delivery");
    await order("confirmed", "cash-on-delivery");
    const online = await order("paid", "gcash");
    await db.sql`insert into order_returns (order_id, reason, amount_in_centavos) values (${cod}, 'damaged', 1000)`;

    const result = await loadOrders(() => db.sql, {});
    if (!result.ok) throw new Error("expected the Orders to load");
    expect(result.list.rows.map((r) => r.id)).toEqual([online]);
    expect(result.list.counts).toMatchObject({ all: 1, "to-pay": 0, "to-ship": 1, returns: 0 });

    const toPay = await loadOrders(() => db.sql, { tab: "to-pay" });
    expect(toPay.ok && toPay.list.rows).toEqual([]);

    expect(await loadOrder(() => db.sql, cod)).toEqual({ ok: true, order: null });
    expect(await loadOrder(() => db.sql, online)).toMatchObject({ ok: true, order: { id: online } });
  });

  it("from the Orders board and Delivery, and a COD delivery opens as none", async () => {
    const cod = await order("dispatched", "cash-on-delivery");
    const online = await order("dispatched", "maya");

    const board = await loadFulfilmentBoard(() => db.sql, { now });
    if (!board.ok) throw new Error("expected the board to load");
    expect(board.board.orders.map((o) => o.id)).toEqual([online]);

    expect(await loadDelivery(db.sql, cod, true)).toBeNull();
    expect(await loadDelivery(db.sql, online, true)).toMatchObject({ id: online });
  });

  it("from the Customer's profile", async () => {
    await order("delivered", "cash-on-delivery");
    const online = await order("delivered", "bank-transfer");

    expect((await getCustomerOrders(db.sql, "c1")).map((o) => o.id)).toEqual([online]);
  });

  it("from the dashboard's queues, with no COD to collect", async () => {
    await order("placed", "cash-on-delivery");
    await order("confirmed", "cash-on-delivery");
    await order("paid", "gcash");

    const attention = await loadAttention(() => db.sql, { modules: ["Orders", "Fulfilment"], now });
    expect(attention.deliveryFees).toMatchObject({ ok: true, count: 0 });
    expect(attention.ordersToPack).toMatchObject({ ok: true, count: 1 });
    expect(attention.codToCollect).toBeUndefined();
  });

  it("from How customers pay", async () => {
    await order("delivered", "cash-on-delivery");
    await order("delivered", "gcash");

    const { payment } = await paymentAndReceivingIn(db.sql, { start: new Date("2026-10-01T00:00:00Z"), end: now });
    expect(payment.map((p) => p.method)).toEqual(["gcash"]);
  });
});
