import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { phaseOf } from "@/features/orders/order-phase";
import { loadOrder, loadOrders, ORDER_TABS } from "@/features/orders/orders";

import { startTestDatabase, type TestDatabase } from "./ticket-database";
// Cash on Delivery is hidden in CREOMS (2026-12-06); these tests cover its kept code, switched on.
vi.mock("@/features/orders/payment-methods", async (original) => ({
  ...(await original<typeof import("@/features/orders/payment-methods")>()),
  COD_ENABLED: true, isHiddenPayment: () => false, shownOrdersSql: () => "true",
}));


let db: TestDatabase;

beforeAll(async () => {
  db = await startTestDatabase();
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.sql`truncate failed_deliveries, order_returns, order_delivery_addresses, order_lines, orders, customers restart identity cascade`;
  await db.sql`insert into customers (id, full_name, first_name, email) values
    ('c1', 'Maria Santos', 'Maria', 'maria@example.com'),
    ('c2', 'Jose Reyes', 'Jose', 'jose@example.com')`;
});

async function order(
  options: {
    customer?: string;
    status?: string;
    fulfillment?: string;
    payment?: string;
    subtotal?: number;
    deliveryFee?: number | null;
    createdAt?: string;
    lines?: [string, number][];
  } = {},
) {
  const [row] = await db.sql<{ id: number }[]>`
    insert into orders (customer_id, status, fulfillment_method, payment_method, subtotal_in_centavos,
      delivery_fee_in_centavos, created_at)
    values (${options.customer ?? "c1"}, ${options.status ?? "placed"}, ${options.fulfillment ?? "delivery"},
      ${options.payment ?? "cash-on-delivery"}, ${options.subtotal ?? 100_000}, ${options.deliveryFee ?? null},
      ${new Date(options.createdAt ?? "2026-10-20T00:00:00Z")})
    returning id`;

  for (const [product, quantity] of options.lines ?? [["Halaya", 1]]) {
    await db.sql`insert into order_lines (order_id, product_name, quantity, price_in_centavos)
      values (${row.id}, ${product}, ${quantity}, 50_000)`;
  }

  return row.id;
}

async function list(query: Parameters<typeof loadOrders>[1] = {}) {
  const result = await loadOrders(() => db.sql, query);
  if (!result.ok) throw new Error("expected the Orders to load");

  return result.list;
}

describe("the Orders list", () => {
  it("has a tab per Order phase, then Returns and All", () => {
    expect(ORDER_TABS).toEqual(["to-pay", "to-ship", "to-receive", "delivered", "completed", "failed", "cancelled", "returns", "all"]);
  });

  it("filters Returns by Orders that have a Return not cancelled, whatever their phase, and counts each Order once", async () => {
    const delivered = await order({ status: "delivered" });
    const received = await order({ status: "received" });
    const withdrawn = await order({ status: "delivered" });
    for (const id of [delivered, delivered, received]) {
      await db.sql`insert into order_returns (order_id, reason, amount_in_centavos) values (${id}, 'damaged', 1000)`;
    }
    await db.sql`insert into order_returns (order_id, reason, amount_in_centavos, status) values (${withdrawn}, 'damaged', 1000, 'cancelled')`;

    const returned = await list({ tab: "returns" });

    expect(returned.rows.map((r) => r.id).sort()).toEqual([delivered, received].sort());
    expect(returned.counts.returns).toBe(2);
    expect(returned.counts.all).toBe(3);
    // The delivered Order's Requested Return holds it Delivered (2026-12-09); the withdrawn one changes nothing.
    expect(returned.counts.delivered).toBe(1);
    expect(returned.counts.completed).toBe(2);
  });

  it("counts every phase, and All is the sum", async () => {
    await order({ status: "placed" });
    await order({ status: "placed", payment: "gcash" });
    await order({ status: "confirmed" });
    await order({ status: "paid", payment: "gcash" });
    await order({ status: "dispatched" });
    const failed = await order({ status: "dispatched" });
    await db.sql`insert into failed_deliveries (id, order_id, reason, next_step, customer_message, staff_id, staff_name)
      values ('00000000-0000-0000-0000-000000000001', ${failed}, 'Customer not home', 'rebook', 'x', 'u1', 'Liza')`;
    await order({ status: "delivered" });
    await order({ status: "cancelled" });

    const { counts } = await list();

    expect(counts).toEqual({
      all: 8,
      "to-pay": 2,
      "to-ship": 2,
      "to-receive": 1,
      failed: 1,
      delivered: 0,
      completed: 1,
      cancelled: 1,
      returns: 0,
      "cancel-requests": 0,
    });
  });

  it("files every status and payment method under the same phase on the server as phaseOf does", async () => {
    const statuses = ["placed", "confirmed", "awaiting payment", "paid", "preparing", "dispatched", "ready for pickup", "delivered", "collected", "received", "cancelled"];
    const expected = new Map<number, string>();
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3);
    for (const [status, ago, extended] of [["delivered", 2, false], ["delivered", 30, false], ["delivered", 30, true], ["collected", 2, false], ["collected", 60, true], ["received", 2, false]] as const) {
      const id = await order({ status, payment: "gcash" });
      await db.sql`update orders set delivered_at = ${status === "collected" ? null : hoursAgo(ago)}, collected_at = ${status === "collected" ? hoursAgo(ago) : null},
        refund_window_extended_at = ${extended ? hoursAgo(1) : null} where id = ${id}`;
      expected.set(id, phaseOf({ status, paymentMethod: "gcash", completedAt: hoursAgo(ago), windowExtended: extended }));
    }
    // A Return still open holds the Order Delivered past the window; one that ended completes it (2026-12-09).
    for (const [ago, returnStatus, returnState] of [[30, "requested", "open"], [30, "goods received", "open"], [2, "declined", "closed"], [2, "refunded", "closed"], [2, "cancelled", null]] as const) {
      const id = await order({ status: "delivered", payment: "gcash" });
      await db.sql`update orders set delivered_at = ${hoursAgo(ago)} where id = ${id}`;
      await db.sql`insert into order_returns (order_id, reason, amount_in_centavos, status) values (${id}, 'damaged', 1000, ${returnStatus})`;
      expected.set(id, phaseOf({ status: "delivered", paymentMethod: "gcash", completedAt: hoursAgo(ago), returnState }));
    }
    for (const status of statuses) {
      for (const payment of ["cash-on-delivery", "gcash", "maya", "bank-transfer"]) {
        expected.set(await order({ status, payment }), phaseOf({ status, paymentMethod: payment }));
      }
    }

    for (const tab of ["to-pay", "to-ship", "to-receive", "delivered", "completed", "cancelled"] as const) {
      const { rows } = await list({ tab, pageSize: 100 });
      expect(rows.map((r) => r.id).sort((a, b) => a - b)).toEqual([...expected].filter(([, phase]) => phase === tab).map(([id]) => id));
    }
  });

  it("shows only the Orders of the chosen tab, newest first", async () => {
    const older = await order({ status: "paid", createdAt: "2026-10-18T00:00:00Z" });
    const newer = await order({ status: "paid", createdAt: "2026-10-19T00:00:00Z" });
    await order({ status: "placed" });

    const { rows } = await list({ tab: "to-ship" });

    expect(rows.map((r) => r.id)).toEqual([newer, older]);
  });

  it("shows All Orders on the All tab", async () => {
    await order({ status: "placed" });
    await order({ status: "delivered" });

    expect((await list({ tab: "all" })).rows).toHaveLength(2);
  });

  it("gives each row its number, date, Customer, items, total and status", async () => {
    const id = await order({
      status: "confirmed",
      subtotal: 120_000,
      deliveryFee: 15_000,
      createdAt: "2026-10-19T00:00:00Z",
      lines: [
        ["Halaya", 2],
        ["Ube Jam", 1],
      ],
    });

    const [row] = (await list()).rows;

    expect(row).toMatchObject({
      id,
      customerId: "c1",
      customerName: "Maria Santos",
      status: "confirmed",
      total: 135_000,
      createdAt: new Date("2026-10-19T00:00:00Z"),
      lines: [
        { product: "Halaya", quantity: 2 },
        { product: "Ube Jam", quantity: 1 },
      ],
    });
  });

  it("derives the payment label from the status", async () => {
    for (const status of ["placed", "confirmed", "awaiting payment", "paid", "preparing", "dispatched", "delivered", "received", "cancelled"]) {
      await order({ status });
    }

    const labels = Object.fromEntries((await list({ pageSize: 50 })).rows.map((r) => [r.status, r.paymentLabel]));

    expect(labels).toEqual({
      placed: "Unpaid",
      confirmed: "Unpaid",
      "awaiting payment": "Unpaid",
      paid: "Paid",
      preparing: "Paid",
      dispatched: "Paid",
      delivered: "Paid",
      received: "Paid",
      cancelled: "Cancelled",
    });
  });

  it("pages the list and keeps counts across pages", async () => {
    for (let i = 0; i < 3; i++) await order({ status: "placed" });

    const second = await list({ tab: "to-pay", page: 2, pageSize: 2 });

    expect(second.rows).toHaveLength(1);
    expect(second).toMatchObject({ page: 2, totalPages: 2, counts: { "to-pay": 3, all: 3 } });
  });

  it("says so instead of throwing when the database cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await loadOrders(() => {
      throw new Error("CREOMS_DATABASE_URL is not set; see .env.example");
    }, {});

    expect(result).toEqual({ ok: false });
    vi.restoreAllMocks();
  });
});

describe("an Order's detail", () => {
  it("uses the saved total for an older Order that got the online Senior/PWD discount, and never exposes Senior/PWD fields", async () => {
    const id = await order();
    await db.sql`update orders set total_in_centavos = subtotal_in_centavos - 500 where id = ${id}`;
    const result = await loadOrder(() => db.sql, id);
    expect(result.ok && result.order).toBeTruthy();
    if (!result.ok || !result.order) return;
    expect(result.order.total).toBe(result.order.subtotal - 500);
    expect(JSON.stringify(result.order)).not.toMatch(/seniorPwd|discount/i);
  });

  it("keeps legacy paid Orders readable without Staff attribution", async () => {
    const id = await order({ status: "paid" });
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { status: "paid", paidBy: null } });
  });

  it("has the items, Delivery fee, address, Payment proof and Customer", async () => {
    const id = await order({
      status: "awaiting payment",
      payment: "gcash",
      subtotal: 100_000,
      deliveryFee: 15_000,
      lines: [["Halaya", 2]],
    });
    await db.sql`insert into order_delivery_addresses (order_id, street, barangay, city, province, postal_code)
      values (${id}, '1 Rizal St', 'Poblacion', 'Makati', 'Metro Manila', '1210')`;
    await db.sql`update orders set gcash_reference_number = '1234567890',
      payment_proof_submitted_at = ${new Date("2026-10-20T01:00:00Z")} where id = ${id}`;

    const result = await loadOrder(() => db.sql, id);

    expect(result.ok && result.order).toMatchObject({
      id,
      status: "awaiting payment",
      paymentLabel: "Unpaid",
      customer: { id: "c1", name: "Maria Santos" },
      subtotal: 100_000,
      deliveryFee: 15_000,
      total: 115_000,
      lines: [{ product: "Halaya", quantity: 2 }],
      address: { street: "1 Rizal St", city: "Makati" },
      paymentProof: { reference: "1234567890" },
    });
  });

  it("is null for an Order that does not exist", async () => {
    expect(await loadOrder(() => db.sql, 999)).toEqual({ ok: true, order: null });
  });

  it("says so instead of throwing when the database cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(
      await loadOrder(() => {
        throw new Error("no database");
      }, 1),
    ).toEqual({ ok: false });
    vi.restoreAllMocks();
  });
});
