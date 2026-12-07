import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { syncConflictEvents } from "@/features/notifications/conflict-events";
import { describeNotification } from "@/features/notifications/describe";
import { syncEmailCopies, type EmailCopies } from "@/features/notifications/email-copies";
import { listNotifications } from "@/features/notifications/notifications";
import { viewerFor } from "@/features/notifications/load";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

type Person = Awaited<ReturnType<EmailCopies["recipients"]>>[number];

let db: TestDatabase;
const sent = new Map<string, { to: string; title: string; body: string; link: string }>();
let people: Person[];
const email: EmailCopies = {
  recipients: async () => people,
  async send(message) {
    if (!sent.has(message.idempotencyKey!)) sent.set(message.idempotencyKey!, { to: message.to, title: message.title, body: message.body, link: message.button.link });
  },
};
const sync = async () => {
  const result = await syncConflictEvents(db.sql, db.sql);
  await syncEmailCopies(db.sql, email, "https://creoms.test");
  return result;
};
const alerts = () => db.sql<{ kind: string; order_id: number; detail: { reason: string } }[]>`
  select kind, order_id, detail from crms.notifications order by id`;

beforeAll(async () => {
  db = await startTestDatabase();
  const statements = readFileSync("docs/db/crms-schema.sql", "utf8").replace(/^--.*$/gm, "").split(";").map(s => s.trim())
    .filter(s => s && !/^(create role|grant|set role|reset role|revoke)/i.test(s))
    // Reconstruct an install from before this change and run the upgrade twice.
    .filter(s => !/^create table crms\.(seen_conflict_events|conflict_sync_state)/i.test(s))
    .map(s => s.replace(", 'payment-conflict', 'refund-failed', 'courier-conflict'", ""))
    .map(s => s.replace(/^(create schema \w+) authorization \w+/i, "$1"));
  for (const statement of statements) await db.sql.unsafe(statement);
  await db.sql.unsafe(readFileSync("docs/db/crms-pending-audit.sql", "utf8"));
  await db.sql.unsafe(readFileSync("docs/db/crms-email-copies.sql", "utf8"));
  const migration = readFileSync("docs/db/crms-conflict-notifications.sql", "utf8");
  await db.sql.unsafe(migration);
  await db.sql.unsafe(migration);
  await db.sql.unsafe(`
    create table order_xendit_invoices (id text primary key, order_id integer not null references orders (id), amount_in_centavos integer not null,
      status text not null, paid_amount_in_centavos integer, needs_manager_review boolean not null default false,
      created_at timestamptz not null default now());
    create table order_refunds (id text primary key, order_id integer not null references orders (id), customer_id text not null references customers (id),
      source text not null, amount_in_centavos integer not null, status text not null, retry_count integer not null default 0,
      created_at timestamptz not null default now())`);
}, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate customers restart identity cascade`;
  await db.sql`truncate crms.notifications, crms.seen_conflict_events, crms.conflict_sync_state, crms.pending_audit_records restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Jane Doe', 'jane@example.com')`;
  await db.sql`insert into orders (customer_id, status, courier) values ('c1', 'cancelled', null), ('c1', 'dispatched', 'Lalamove')`;
  sent.clear();
  people = [
    { id: "ada", username: "ada", email: "ada@shop.test", name: "Ada Cruz", role: "CREOMS Manager", modules: ["Payments", "Fulfilment"] },
    { id: "ceo", username: "ceo", email: "ceo@shop.test", name: "Cy Ong", role: "CEO", modules: ["Payments"] },
    { id: "ben", username: "ben", email: "ben@shop.test", name: "Ben Reyes", role: "Staff / Employee", modules: ["Payments", "Fulfilment"] },
  ];
  // The first sync baselines.
  expect(await syncConflictEvents(db.sql, db.sql)).toEqual({ baselined: true, created: 0 });
});

const paidAfterCancel = () => db.sql`insert into order_xendit_invoices (id, order_id, amount_in_centavos, status, paid_amount_in_centavos, needs_manager_review)
  values ('inv-1', 1, 50000, 'PAID', 50000, true)`;
const refundFailed = () => db.sql`insert into order_refunds (id, order_id, customer_id, source, amount_in_centavos, status)
  values ('rf-1', 1, 'c1', 'cancellation', 50000, 'failed')`;
const booking = (id: string, status: string, at = "now()") => db.sql.unsafe(`insert into order_lalamove_bookings
  (id, order_id, status, price_in_centavos, booked_by_id, booked_by_name, created_at) values ('${id}', 2, '${status}', 10500, 's1', 'Ana', ${at})`);

describe("Conflict alerts", () => {
  it("the first sync baselines conflicts already there", async () => {
    await db.sql`truncate crms.conflict_sync_state`;
    await paidAfterCancel();
    expect(await sync()).toEqual({ baselined: true, created: 0 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(sent.size).toBe(0);
  });

  it("money after cancellation alerts and emails each Manager with Payments once, with no amount", async () => {
    await paidAfterCancel();
    expect(await sync()).toEqual({ baselined: false, created: 1 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(await alerts()).toEqual([{ kind: "payment-conflict", order_id: 1, detail: { reason: "cancelled" } }]);
    expect([...sent.values()].map(m => m.to).sort()).toEqual(["ada@shop.test", "ceo@shop.test"]);
    expect(sent.get("creoms.email.1.ada")).toEqual({ to: "ada@shop.test", title: "Conflicts & money: Order #1",
      body: "A Xendit payment for Order #1 arrived after it was cancelled. A Manager must refund it",
      link: "https://creoms.test/transactions?tab=payment" });
    expect(JSON.stringify([...sent.values()])).not.toMatch(/500|₱/);
  });

  it("money for a different amount says so", async () => {
    await db.sql`update orders set status = 'awaiting payment' where id = 1`;
    await paidAfterCancel();
    await sync();
    expect((await alerts())[0].detail).toEqual({ reason: "amount" });
    expect(sent.get("creoms.email.1.ada")!.body).toBe("A Xendit payment for Order #1 does not match the Order. A Manager must refund or settle it");
  });

  it("a failed refund alerts once per failed try, and links to the refunds on Transactions", async () => {
    await refundFailed();
    expect(await sync()).toEqual({ baselined: false, created: 1 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(sent.get("creoms.email.1.ada")).toMatchObject({
      body: "Xendit could not send the cancellation refund for Order #1 to Jane Doe. Retry it or record it sent by hand",
      link: "https://creoms.test/transactions?tab=refund" });
    // A Retry that fails again is a new occurrence.
    await db.sql`update order_refunds set status = 'pending', retry_count = 1`;
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    await db.sql`update order_refunds set status = 'failed'`;
    expect(await sync()).toEqual({ baselined: false, created: 1 });
  });

  it("Lalamove Completed while the Order is not delivered alerts the Managers with Fulfilment", async () => {
    await booking("LL1", "COMPLETED");
    expect(await sync()).toEqual({ baselined: false, created: 1 });
    expect([...sent.values()]).toEqual([{ to: "ada@shop.test", title: "Conflicts & money: Order #2",
      body: "Lalamove says Order #2 was delivered, but it is not marked delivered", link: "https://creoms.test/delivery/2" }]);
  });

  it("Lalamove cancelled while the Order shows dispatched with no failure alerts; with a failure recorded it does not", async () => {
    await booking("LL1", "CANCELED");
    expect(await sync()).toEqual({ baselined: false, created: 1 });
    expect(await alerts()).toEqual([{ kind: "courier-conflict", order_id: 2, detail: { reason: "cancelled" } }]);

    await db.sql`insert into orders (customer_id, status, courier) values ('c1', 'dispatched', 'Lalamove')`;
    await db.sql`insert into failed_deliveries (id, order_id, reason, next_step, customer_message, staff_id, staff_name)
      values ('fd1', 3, 'No one home', 'cancel', 'Sorry', 's1', 'Ana')`;
    await db.sql`insert into order_lalamove_bookings (id, order_id, status, price_in_centavos, booked_by_id, booked_by_name)
      values ('LL2', 3, 'CANCELED', 10500, 's1', 'Ana')`;
    expect(await sync()).toEqual({ baselined: false, created: 0 });
  });

  it("only the Order's latest booking counts, so an older cancelled booking raises nothing", async () => {
    await booking("LL0", "CANCELED", "now() - interval '1 hour'");
    await booking("LL1", "ON_GOING");
    expect(await sync()).toEqual({ baselined: false, created: 0 });
  });

  it("Staff do not receive them, in the bell or by email", async () => {
    await paidAfterCancel();
    await refundFailed();
    await booking("LL1", "COMPLETED");
    expect(await sync()).toEqual({ baselined: false, created: 3 });
    expect([...sent.values()].some(m => m.to === "ben@shop.test")).toBe(false);
    const staff = viewerFor({ username: "ben", role: "Staff / Employee" }, ["/transactions", "/delivery", "/orders"])!;
    expect(await listNotifications(db.sql, "crms", 20, staff)).toEqual({ unread: 0, notifications: [] });
    const manager = viewerFor({ username: "ada", role: "CREOMS Manager" }, ["/transactions", "/delivery"])!;
    const feed = await listNotifications(db.sql, "crms", 20, manager);
    expect(feed.notifications.map(n => n.kind).sort()).toEqual(["courier-conflict", "payment-conflict", "refund-failed"]);
    expect(describeNotification(feed.notifications[0]).href).toBe("/delivery/2");
  });

  it("resolving a conflict raises nothing new", async () => {
    await paidAfterCancel();
    await refundFailed();
    await booking("LL1", "COMPLETED");
    await sync();
    sent.clear();
    await db.sql`update order_xendit_invoices set needs_manager_review = false`;
    await db.sql`update order_refunds set status = 'manual-done'`;
    await db.sql`update orders set status = 'delivered' where id = 2`;
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(sent.size).toBe(0);
  });

  it("a storefront without the tables yet reads nothing", async () => {
    await db.sql`alter table order_refunds rename to order_refunds_later`;
    try {
      expect(await sync()).toEqual({ baselined: false, created: 0 });
    } finally {
      await db.sql`alter table order_refunds_later rename to order_refunds`;
    }
  });
});
