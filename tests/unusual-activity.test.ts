import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadUnusualActivity, dismissUnusualActivity } from "@/features/dashboard/unusual-activity";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;
const now = new Date("2026-11-16T08:00:00Z");
const staff = { id: "s1", name: "Rhea", username: "rhea", email: "rhea@example.com", role: "CREOMS Manager" };
const modules = ["Returns", "Fulfilment"];
const open = (person = staff, held = modules, at = now) => loadUnusualActivity({ source: db.sql, crms: db.sql }, person, held, at);
beforeAll(async () => {
  db = await startTestDatabase();
  await db.sql`create schema crms`;
  await db.sql.unsafe(readFileSync("docs/db/crms-unusual-activity.sql", "utf8"));
}, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate crms.unusual_activity_dismissals, customers restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Maria', 'maria@example.com')`;
});
async function order(ageHours = 0, rejections = 0) {
  const [row] = await db.sql<{ id: number }[]>`insert into orders
    (customer_id, status, payment_method, payment_proof_submitted_at, payment_proof_rejections)
    values ('c1', 'awaiting payment', 'gcash', ${new Date(+now - ageHours * 3600000)}, ${rejections}) returning id`;
  return row.id;
}
it("raises no Payments card: manual payment proofs are retired (#826)", async () => {
  for (let i = 0; i < 10; i++) await order(48, 3);
  expect(await open(staff, ["Payments", ...modules])).toEqual({ cards: [], unavailable: [] });
});

async function returned(product = "Ube", at = now, status = "requested", sizes = 1) {
  const id = await order();
  const [r] = await db.sql<{ id: number }[]>`insert into order_returns (order_id, reason, amount_in_centavos, requested_at, status)
    values (${id}, 'damaged', 100, ${at}, ${status}) returning id`;
  for (let i = 0; i < sizes; i++) {
    const [line] = await db.sql<{ id: number }[]>`insert into order_lines (order_id, product_name) values (${id}, ${product}) returning id`;
    await db.sql`insert into order_return_items (return_id, order_line_id, product_name, size_label, quantity, price_in_centavos)
      values (${r.id}, ${line.id}, ${product}, ${String(i)}, 1, 100)`;
  }
  return r.id;
}
it("counts distinct Returns per product across sizes, excluding the seven-day boundary, future and declined Returns", async () => {
  await returned("Ube", now, "requested", 2);
  await returned();
  const boundary = new Date(+now - 7 * 24 * 3600000);
  await returned("Ube", boundary);
  await returned("Ube", new Date(+now + 1));
  await returned("Ube", now, "declined");
  await returned("Ube", now, "cancelled");
  await returned("Flan");
  expect((await open(staff, ["Returns"])).cards).toEqual([]);
  const id = await returned("Ube", new Date(+boundary + 1));
  expect((await open(staff, ["Returns"])).cards[0]).toMatchObject({ key: "return-spike:Ube", numbers: { count: 3, days: 7 }, links: expect.arrayContaining([{ label: `Return #${id}`, href: `/refund-requests/${id}` }]) });
});
async function failed(id: number, attempt: string, disposition: string | null = null, rebooked: Date | null = null) {
  await db.sql`insert into failed_deliveries (id, order_id, reason, next_step, customer_message, staff_id, staff_name, disposition, rebooked_at)
    values (${attempt}, ${id}, 'Customer not home', 'rebook', 'Hello', 's1', 'Rhea', ${disposition}, ${rebooked})`;
}
it("fires at three unresolved delivery Orders, excluding duplicate attempts, rebooked, disposed and delivered Orders", async () => {
  const ids = [await order(), await order(), await order(), await order(), await order(), await order()];
  await db.sql`update orders set status = 'dispatched'`;
  await failed(ids[0], "a"); await failed(ids[0], "b"); await failed(ids[1], "c");
  await failed(ids[3], "d", "restock"); await failed(ids[4], "e", null, now);
  await failed(ids[5], "f");
  await db.sql`update orders set status = 'delivered' where id = ${ids[5]}`;
  expect((await open(staff, ["Fulfilment"])).cards).toEqual([]);
  await failed(ids[2], "g");
  expect((await open(staff, ["Fulfilment"])).cards[0]).toMatchObject({ key: "failed-deliveries", numbers: { count: 3 }, links: expect.arrayContaining([{ label: `Order #${ids[2]}`, href: `/orders/${ids[2]}/failed-delivery` }]) });
});
const spike = async (product = "Ube", count = 3) => { for (let i = 0; i < count; i++) await returned(product); };
const deps = () => ({ source: db.sql, crms: db.sql });

it("gates Staff and Managers (Admin included) by Module and fails closed for unknown Roles (Staff since 2026-11-30)", async () => {
  await spike();
  expect((await open(staff, [])).cards).toEqual([]);
  expect((await open(staff, ["Payments"])).cards).toEqual([]);
  expect((await open(staff, ["Returns"])).cards.map(c => c.module)).toEqual(["Returns"]);
  expect((await open({ ...staff, role: "CREOMS Manager" }, ["Returns"])).cards.map(c => c.module)).toEqual(["Returns"]);
  expect((await open({ ...staff, role: "Admin" }, ["Returns"])).cards.map(c => c.module)).toEqual(["Returns"]);
  for (const role of ["Auditor", "Customer"]) {
    expect((await open({ ...staff, role })).cards).toEqual([]);
    expect(await dismissUnusualActivity(deps(), { ...staff, role }, modules, "return-spike:Ube", { count: 3, days: 7 }, now)).toMatchObject({ ok: false });
  }
  for (const role of ["Staff", "Staff/Employee"]) {
    const person = { ...staff, id: `staff-${role}`, role };
    const [card] = (await open(person, ["Returns"])).cards;
    expect(card.module).toBe("Returns");
    expect(await dismissUnusualActivity(deps(), person, ["Returns"], card.key, card.numbers, now)).toEqual({ ok: true });
  }
});
it("returns at most five cards by descending urgency with a stable tie break", async () => {
  for (let i = 0; i < 7; i++) await spike(`P${i}`, 3 + i);
  const cards = (await open(staff, ["Returns"])).cards;
  expect(cards).toHaveLength(5);
  expect(cards.map(c => c.key)).toEqual(["return-spike:P6", "return-spike:P5", "return-spike:P4", "return-spike:P3", "return-spike:P2"]);
});
it("dismisses per person, stays hidden on equal or improved numbers and returns only on worsening", async () => {
  await spike();
  const card = (await open()).cards[0];
  expect(await dismissUnusualActivity(deps(), staff, modules, card.key, card.numbers, now)).toEqual({ ok: true });
  expect((await open()).cards).toEqual([]);
  expect((await open({ ...staff, id: "s2" })).cards).toHaveLength(1);
  await returned("Ube");
  expect((await open()).cards[0]).toMatchObject({ key: "return-spike:Ube", numbers: { count: 4 } });
});
it("refuses stale, fabricated or unauthorized dismissals without suppressing current cards", async () => {
  await spike();
  for (const [held, numbers] of [[modules, { count: 1000, days: 7 }], [[], { count: 3, days: 7 }]] as const) {
    expect(await dismissUnusualActivity(deps(), staff, held, "return-spike:Ube", numbers, now)).toMatchObject({ ok: false, reason: expect.any(String) });
  }
  expect((await open()).cards).toHaveLength(1);
});
it("reports a failed source Module while keeping other Modules usable", async () => {
  await spike();
  await db.sql`alter table failed_deliveries rename to unavailable_deliveries`;
  try {
    expect(await open()).toMatchObject({ cards: [expect.objectContaining({ key: "return-spike:Ube" })], unavailable: ["Fulfilment"] });
  } finally { await db.sql`alter table unavailable_deliveries rename to failed_deliveries`; }
});
it("returns a plain refusal on a failed dismissal and preserves the alert", async () => {
  await spike();
  const card = (await open()).cards[0];
  await db.sql`alter table crms.unusual_activity_dismissals rename to unavailable_dismissals`;
  try {
    expect(await dismissUnusualActivity(deps(), staff, modules, card.key, card.numbers, now)).toEqual({ ok: false, reason: "Could not dismiss this Unusual activity card. Please try again." });
    expect(await open()).toEqual({ cards: [], unavailable: modules });
  } finally { await db.sql`alter table crms.unavailable_dismissals rename to unusual_activity_dismissals`; }
  expect((await open()).cards).toHaveLength(1);
});

it("keeps each dismissed metric's high-water value when another metric worsens", async () => {
  await spike();
  // An earlier dismissal saw more Returns (5) but a shorter window (3 days) than the card now shows (3 in 7 days).
  await db.sql`insert into crms.unusual_activity_dismissals (staff_id, alert_key, numbers) values (${staff.id}, 'return-spike:Ube', ${db.sql.json({ count: 5, days: 3 })})`;
  const card = (await open()).cards[0];
  expect(card.numbers).toEqual({ count: 3, days: 7 });
  expect(await dismissUnusualActivity(deps(), staff, modules, card.key, card.numbers, now)).toEqual({ ok: true });
  const [row] = await db.sql<{ numbers: Record<string, number> }[]>`select numbers from crms.unusual_activity_dismissals where alert_key = 'return-spike:Ube'`;
  expect(row.numbers).toEqual({ count: 5, days: 7 });
  await returned("Ube"); await returned("Ube");
  // 5 is no more than the 5 already dismissed.
  expect((await open()).cards).toEqual([]);
  await returned("Ube");
  expect((await open()).cards[0].numbers).toEqual({ count: 6, days: 7 });
});

describe("epic-crms#914: cancel requests and refunds left waiting", () => {
  const hoursAgo = (h: number) => new Date(+now - h * 3600000);
  const worker = { ...staff, id: "s2", role: "Staff" };
  async function paidOrder() {
    const [row] = await db.sql<{ id: number }[]>`insert into orders (customer_id, status, payment_method) values ('c1', 'paid', 'gcash') returning id`;
    return row.id;
  }

  it("shows Managers holding Orders the cancel requests waiting more than 4 hours, To ship and after dispatch, and not to Staff", async () => {
    const old = await paidOrder(), fresh = await paidOrder(), dispatched = await paidOrder(), decided = await paidOrder();
    await db.sql`insert into order_cancel_requests (id, order_id, reason, created_at) values
      (gen_random_uuid(), ${old}, 'Changed my mind', ${hoursAgo(5)}), (gen_random_uuid(), ${fresh}, 'Changed my mind', ${hoursAgo(3)})`;
    await db.sql`insert into order_cancellations (id, order_id, reason, actor_type, actor_id, actor_name, created_at) values
      (gen_random_uuid(), ${dispatched}, 'The delivery failed: Recipient unreachable.', 'courier', 'lalamove', 'Lalamove', ${hoursAgo(6)})`;
    await db.sql`insert into order_cancellations (id, order_id, reason, actor_type, actor_id, actor_name, approval_status, created_at) values
      (gen_random_uuid(), ${decided}, 'Changed my mind', 'staff', 's1', 'Mark', 'approved', ${hoursAgo(9)})`;
    const { cards } = await open(staff, ["Orders"]);
    expect(cards).toEqual([expect.objectContaining({ key: "cancel-requests-waiting", module: "Orders", numbers: { count: 2 },
      links: [{ label: `Order #${old}`, href: `/orders/${old}` }, { label: `Order #${dispatched}`, href: `/orders/${dispatched}` }] })]);
    expect((await open(worker, ["Orders"])).cards).toEqual([]);
    expect((await open(staff, ["Returns"])).cards).toEqual([]);
  });

  it("shows Managers holding Payments the refunds On its way for more than 24 hours, linking to Check with Xendit", async () => {
    await db.sql`create table if not exists order_refunds (id text primary key, order_id integer not null, amount_in_centavos integer not null,
      status text not null, updated_at timestamptz not null default now())`;
    await db.sql`truncate order_refunds`;
    const stuck = await paidOrder(), recent = await paidOrder(), failed = await paidOrder();
    await db.sql`insert into order_refunds (id, order_id, amount_in_centavos, status, updated_at) values
      ('ref_1', ${stuck}, 100, 'pending', ${hoursAgo(25)}), ('ref_2', ${recent}, 100, 'pending', ${hoursAgo(23)}),
      ('ref_3', ${failed}, 100, 'failed', ${hoursAgo(48)})`;
    const { cards } = await open(staff, ["Payments"]);
    expect(cards).toEqual([expect.objectContaining({ key: "refunds-on-their-way", module: "Payments", numbers: { count: 1 },
      links: [{ label: `Check Order #${stuck}'s refund with Xendit`, href: "/transactions?tab=refund&period=all" }] })]);
    expect((await open(worker, ["Payments"])).cards).toEqual([]);
    await db.sql`drop table order_refunds`;
  });
});
