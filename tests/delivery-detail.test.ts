import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { loadDelivery } from "@/features/orders/delivery-detail";
import { loadFulfilmentBoard } from "@/features/orders/fulfilment";
import { startTestDatabase, type TestDatabase } from "./ticket-database";
// Cash on Delivery is hidden in CREOMS (2026-12-06); these tests cover its kept code, switched on.
vi.mock("@/features/orders/payment-methods", async (original) => ({
  ...(await original<typeof import("@/features/orders/payment-methods")>()),
  COD_ENABLED: true, isHiddenPayment: () => false, shownOrdersSql: () => "true",
}));


let db: TestDatabase;

beforeAll(async () => { db = await startTestDatabase(); }, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate order_lalamove_bookings, failed_deliveries, order_delivery_addresses, order_lines, orders, customers restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Maria Santos', 'maria@example.com')`;
});

async function dispatched(payment = "cash-on-delivery") {
  const [row] = await db.sql<{ id: number }[]>`
    insert into orders (customer_id, status, payment_method, subtotal_in_centavos, delivery_fee_in_centavos, courier, courier_tracking_url,
      rider_name, rider_plate, rider_phone, dispatched_at)
    values ('c1', 'dispatched', ${payment}, 50000, 9300, 'Lalamove', 'https://share.lalamove.com/x', 'Juan', 'ABC 1234', '09181234567', now())
    returning id`;
  await db.sql`insert into order_delivery_addresses (order_id, street, barangay, city, province, postal_code, latitude, longitude)
    values (${row.id}, '1 Rizal St', 'San Roque', 'Antipolo', 'Rizal', '1870', 14.57, 121.08)`;
  return row.id;
}

async function booked(orderId: number, status = "ON_GOING", completed = false) {
  await db.sql`insert into order_lalamove_bookings (id, order_id, status, share_link, price_in_centavos, booked_by_id, booked_by_name, completed_at, pod_image_url)
    values ('LL1', ${orderId}, ${status}, 'https://share.lalamove.com/x', 10500, 's1', 'Ana Reyes',
      ${completed ? new Date() : null}, ${completed ? "https://pod.lalamove.com/1.jpg" : null})`;
}

describe("one delivery's details", () => {
  it("reads the pin, the courier, the rider and the saved Lalamove booking", async () => {
    const id = await dispatched();
    await booked(id);
    const delivery = await loadDelivery(db.sql, id, true);
    expect(delivery).toMatchObject({
      id, total: 59300, customerName: "Maria Santos", address: "1 Rizal St, San Roque, Antipolo, Rizal",
      dropOff: { lat: 14.57, lng: 121.08 }, courier: "Lalamove", rider: { name: "Juan", plate: "ABC 1234", phone: "09181234567" },
      cod: null, failedOpen: false, booking: { id: "LL1", status: "ON_GOING", price: 10500, bookedBy: "Ana Reyes", completedAt: null },
    });
  });

  it("never reads rider details for a viewer who may not see them, and has no booking for a manual link", async () => {
    const id = await dispatched();
    const delivery = await loadDelivery(db.sql, id, false);
    expect(delivery?.rider).toBeNull();
    expect(delivery?.booking).toBeNull();
    expect(await loadDelivery(db.sql, 999, true)).toBeNull();
  });

  it("opens on a store that has no dispatched_at column yet, and reads the dispatch time where it has one", async () => {
    const id = await dispatched();
    expect((await loadDelivery(db.sql, id, true))?.dispatchedAt).toBeInstanceOf(Date);
    await db.sql`alter table orders rename column dispatched_at to dispatched_at_hidden`;
    try {
      const delivery = await loadDelivery(db.sql, id, true);
      expect(delivery).toMatchObject({ id, dispatchedAt: null });
    } finally {
      await db.sql`alter table orders rename column dispatched_at_hidden to dispatched_at`;
    }
  });
});

describe("the Delivery list's data", () => {
  it("carries the latest Lalamove status, and flags a Lalamove-delivered COD Order's cash until it is recorded", async () => {
    const id = await dispatched();
    await booked(id, "COMPLETED", true);
    await db.sql`update orders set status = 'delivered', delivered_at = now() where id = ${id}`;
    const result = await loadFulfilmentBoard(() => db.sql);
    if (!result.ok) throw new Error("board did not load");
    expect(result.board.orders[0]).toMatchObject({
      courier: { name: "Lalamove", rider: "Juan" }, lalamove: { status: "COMPLETED" }, cashToRecord: true,
    });
    await db.sql`update orders set cod_collected_at = now(), cod_collected_amount_in_centavos = 59300 where id = ${id}`;
    const after = await loadFulfilmentBoard(() => db.sql);
    expect(after.ok && after.board.orders[0].cashToRecord).toBe(false);
  });
});

describe("a booking Lalamove found no rider for", () => {
  it("carries when Lalamove found no rider, so the page can say why the Order is back in To ship", async () => {
    await db.sql`insert into customers (id, full_name, email) values ('c9', 'Jane Doe', 'jane@example.com') on conflict do nothing`;
    const [{ id }] = await db.sql<{ id: number }[]>`insert into orders (customer_id, status) values ('c9', 'preparing') returning id`;
    await db.sql`insert into order_lalamove_bookings (id, order_id, status, price_in_centavos, booked_by_id, booked_by_name, no_rider_at)
      values ('LL9', ${id}, 'EXPIRED', 10500, 's1', 'Ana', '2026-12-06T03:00:00Z')`;
    const delivery = await loadDelivery(db.sql, id, true);
    expect(delivery?.booking?.noRiderAt?.toISOString()).toBe("2026-12-06T03:00:00.000Z");
  });
});
