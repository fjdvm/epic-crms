import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { loadCancellationState } from "@/features/orders/cancellation-state";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;
vi.mock("@/lib/db", () => ({ database: () => db.sql }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => db.sql }));

const REQUEST = "00000000-0000-4000-8000-000000000001";

beforeAll(async () => {
  db = await startTestDatabase();
  await db.sql.unsafe(`create schema if not exists crms;
    create table if not exists crms.approval_requests (id uuid primary key, status text not null, decline_reason text)`);
}, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate customers restart identity cascade`;
  await db.sql`truncate crms.approval_requests`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Jane Doe', 'jane@example.com')`;
  await db.sql`insert into orders (customer_id, status, payment_method, delivery_fee_in_centavos) values ('c1', 'dispatched', 'gcash', 12000)`;
  await db.sql`insert into order_cancellations (id, order_id, reason, actor_type, actor_id, actor_name) values (${REQUEST}, 1, 'Not home twice', 'staff', 's1', 'Ana')`;
  await db.sql`insert into crms.approval_requests (id, status) values (${REQUEST}, 'approved')`;
});

const failed = (reason: string, rebooked = false) => db.sql`insert into failed_deliveries (id, order_id, reason, next_step, customer_message, staff_id, staff_name, rebooked_at)
  values (${`f-${reason}`}, 1, ${reason}, 'request-cancellation', 'We could not deliver.', 's1', 'Ana', ${rebooked ? new Date() : null})`;

it("names the delivery fee kept after an open failed delivery the Customer caused", async () => {
  await failed("Customer not home");
  expect(await loadCancellationState(1)).toMatchObject({ status: "approved", feeKept: { reason: "Customer not home", amount: 12000 } });
});

it("keeps nothing after damage in transit, a rebooked attempt, or no failed delivery", async () => {
  expect((await loadCancellationState(1))?.feeKept).toBeNull();
  await failed("Wrong or incomplete address", true);
  expect((await loadCancellationState(1))?.feeKept).toBeNull();
  await failed("Damaged in transit");
  expect((await loadCancellationState(1))?.feeKept).toBeNull();
});
