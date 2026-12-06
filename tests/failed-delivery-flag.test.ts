import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { flagFor, flagText } from "@/features/orders/failed-delivery";
import { loadFailedDeliveryFlags } from "@/features/orders/failed-delivery-flag";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;
beforeAll(async () => { db = await startTestDatabase(); }, 60_000);
afterAll(async () => { await db.close(); });

async function failure(id: string, orderId: number, reason: string, at: string) {
  await db.sql`insert into failed_deliveries (id, order_id, reason, next_step, customer_message, staff_id, staff_name, created_at)
    values (${id}, ${orderId}, ${reason}, 'request-cancellation', 'Hi', 's1', 'Ana', ${at})`;
}

describe("the failed-delivery flag (owner's decision, 2026-12-07)", () => {
  beforeEach(async () => {
    await db.sql`truncate customers restart identity cascade`;
    await db.sql`insert into customers (id, full_name, email) values ('c1', 'Jane Doe', 'jane@example.com'), ('c2', 'Ben Cruz', 'ben@example.com')`;
    await db.sql`insert into orders (customer_id, status, fulfillment_method, payment_method) values
      ('c1', 'cancelled', 'delivery', 'gcash'), ('c1', 'paid', 'delivery', 'gcash'), ('c2', 'cancelled', 'delivery', 'gcash')`;
  });

  it("appears after a Customer-caused failure, on the Customer and on their later Orders, with its reason and Order", async () => {
    await failure("f1", 1, "Recipient unreachable", "2026-12-07T02:00:00Z");
    const flags = await loadFailedDeliveryFlags(() => db.sql, ["c1", "c2"]);
    expect(flags.get("c1")).toEqual([{ orderId: 1, reason: "Recipient unreachable", at: "2026-12-07T02:00:00.000Z" }]);
    expect(flags.has("c2")).toBe(false);
    const later = flagFor(flags.get("c1"), 2);
    expect(later && flagText(later)).toBe("Earlier failed delivery: Recipient unreachable on Order #1");
    // The Customer Profile shows the latest; the Order that failed shows none of its own.
    expect(flagFor(flags.get("c1"))).toMatchObject({ orderId: 1 });
    expect(flagFor(flags.get("c1"), 1)).toBeNull();
  });

  it.each(["Customer not home", "Wrong or incomplete address", "Refused the item"])("appears after %s", async (reason) => {
    await failure("f1", 1, reason, "2026-12-07T02:00:00Z");
    expect(flagFor((await loadFailedDeliveryFlags(() => db.sql, ["c1"])).get("c1"), 2)).toMatchObject({ reason });
  });

  it("does not appear after damage in transit or no rider found", async () => {
    await failure("f1", 1, "Damaged in transit", "2026-12-07T02:00:00Z");
    await failure("f2", 1, "No rider found", "2026-12-07T03:00:00Z");
    expect(await loadFailedDeliveryFlags(() => db.sql, ["c1"])).toEqual(new Map());
  });

  it("shows the newest Customer-caused failure first", async () => {
    await failure("f1", 1, "Customer not home", "2026-12-01T02:00:00Z");
    await failure("f2", 3, "Refused the item", "2026-12-02T02:00:00Z");
    await failure("f3", 2, "Wrong or incomplete address", "2026-12-07T02:00:00Z");
    const flags = await loadFailedDeliveryFlags(() => db.sql, ["c1"]);
    expect(flagFor(flags.get("c1"))).toMatchObject({ orderId: 2, reason: "Wrong or incomplete address" });
    expect(flagFor(flags.get("c1"), 2)).toMatchObject({ orderId: 1 });
  });

  it("an unreadable table shows no flag instead of breaking the page", async () => {
    expect(await loadFailedDeliveryFlags(() => { throw new Error("CREOMS_DATABASE_URL is not set"); }, ["c1"])).toEqual(new Map());
    expect(await loadFailedDeliveryFlags(() => db.sql, [])).toEqual(new Map());
  });
});
