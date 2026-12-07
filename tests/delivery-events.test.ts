import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { describeNotification } from "@/features/notifications/describe";
import { syncDeliveryEvents } from "@/features/notifications/delivery-events";
import { syncEmailCopies, type EmailCopies } from "@/features/notifications/email-copies";
import { EMAIL_CATEGORY_OF } from "@/features/notifications/email-categories";
import { viewerFor } from "@/features/notifications/load";
import { listNotifications } from "@/features/notifications/notifications";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;

beforeAll(async () => {
  db = await startTestDatabase();
  const statements = readFileSync("docs/db/crms-schema.sql", "utf8")
    .replace(/^--.*$/gm, "").split(";").map(s => s.trim())
    .filter(s => s && !/^(create role|grant|set role|reset role|revoke)/i.test(s))
    // Reconstruct an install from before #920 and run the upgrade twice.
    .filter(s => !/^create table crms\.seen_delivery_late/i.test(s))
    .map(s => s.replace(", 'delivery-late'", ""))
    .map(s => s.replace(/^(create schema \w+) authorization \w+/i, "$1"));
  for (const statement of statements) await db.sql.unsafe(statement);
  await db.sql.unsafe(readFileSync("docs/db/crms-pending-audit.sql", "utf8"));
  await db.sql.unsafe(readFileSync("docs/db/crms-email-copies.sql", "utf8"));
  const migration = readFileSync("docs/db/crms-delivery-alerts.sql", "utf8");
  await db.sql.unsafe(migration);
  await db.sql.unsafe(migration);
}, 60_000);

afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate customers restart identity cascade`;
  await db.sql`truncate crms.notifications, crms.seen_no_rider, crms.no_rider_sync_state, crms.seen_delivery_late, crms.email_preferences restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Jane Doe', 'jane@example.com')`;
  await db.sql`insert into orders (customer_id, status) values ('c1', 'preparing')`;
});

const sync = () => syncDeliveryEvents(db.sql, db.sql);
const viewer = (pages: string[], role = "Staff / Employee") => viewerFor({ username: "ada", role }, pages)!;
async function ended(status: string, id = "LL1") {
  await db.sql`insert into order_lalamove_bookings (id, order_id, status, price_in_centavos, booked_by_id, booked_by_name, no_rider_at)
    values (${id}, 1, ${status}, 10500, 's1', 'Ana', now())`;
}
async function late(reason: "no-pickup" | "past-eta", id = "LL1") {
  await db.sql`insert into order_lalamove_bookings (id, order_id, status, price_in_centavos, booked_by_id, booked_by_name, late_at, late_reason)
    values (${id}, 1, ${reason === "past-eta" ? "PICKED_UP" : "ASSIGNING_DRIVER"}, 10500, 's1', 'Ana', now(), ${reason})`;
}

describe("Lalamove failure alerts (#920)", () => {
  it("the first sync baselines bookings that ended before, without alerting", async () => {
    await ended("EXPIRED");
    expect(await sync()).toEqual({ baselined: true, created: 0 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
  });

  it.each([
    ["EXPIRED", "Lalamove found no rider for Order #1"],
    ["CANCELED", "The Lalamove rider cancelled Order #1"],
    ["REJECTED", "Lalamove rejected the booking for Order #1"],
  ])("%s alerts the team once as a failed delivery", async (status, text) => {
    await sync();
    await ended(status);
    expect(await sync()).toEqual({ baselined: false, created: 1 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    const feed = await listNotifications(db.sql, "crms", 20, viewer(["/delivery"]));
    expect(feed.notifications).toMatchObject([{ kind: "delivery-failed", orderId: 1, detail: { status } }]);
    expect(describeNotification(feed.notifications[0])).toEqual({
      text: `${text}. It is back in To ship: book Lalamove again or use a manual courier.`, href: "/delivery/1",
    });
  });
});

describe("Lalamove late alerts (#920)", () => {
  it("a late delivery alerts once, even on the very first sync", async () => {
    await late("no-pickup");
    expect(await sync()).toEqual({ baselined: true, created: 1 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    const [n] = (await listNotifications(db.sql, "crms", 20, viewer(["/delivery"]))).notifications;
    expect(n).toMatchObject({ kind: "delivery-late", orderId: 1, detail: { late: "no-pickup" } });
    expect(describeNotification(n)).toEqual({ text: "Order #1 for Jane Doe is late: no rider has picked it up yet.", href: "/delivery/1" });
  });

  it("says when the rider is past the estimated arrival", async () => {
    await late("past-eta");
    await sync();
    const [n] = (await listNotifications(db.sql, "crms", 20, viewer(["/delivery"]))).notifications;
    expect(describeNotification(n).text).toBe("Order #1 for Jane Doe is late: the rider is past the estimated arrival.");
  });

  it("is seen by Fulfilment holders and Managers with Orders, not by Staff with Orders only", async () => {
    await late("no-pickup");
    await sync();
    expect((await listNotifications(db.sql, "crms", 20, viewer(["/delivery"]))).unread).toBe(1);
    expect((await listNotifications(db.sql, "crms", 20, viewer(["/orders"], "CREOMS Manager"))).unread).toBe(1);
    expect((await listNotifications(db.sql, "crms", 20, viewer(["/orders"]))).unread).toBe(0);
  });

  it("a storefront without the late column yet still syncs failures", async () => {
    await db.sql`alter table order_lalamove_bookings drop column late_at`;
    try {
      await sync();
      await ended("EXPIRED");
      expect(await sync()).toEqual({ baselined: false, created: 1 });
    } finally {
      await db.sql`alter table order_lalamove_bookings add column late_at timestamptz`;
    }
  });
});

describe("Team emails through the Staff email foundation (#920)", () => {
  const sent: { key: string; to: string; title: string; body: string }[] = [];
  const email: EmailCopies = {
    recipients: async () => [
      { id: "u1", username: "u1", email: "staff@shop.test", name: "Staff", role: "Staff / Employee", modules: ["Fulfilment"] },
      { id: "u2", username: "u2", email: "manager@shop.test", name: "Manager", role: "CREOMS Manager", modules: ["Orders"] },
      { id: "u3", username: "u3", email: "orders@shop.test", name: "Orders", role: "Staff / Employee", modules: ["Orders"] },
    ],
    async send(message) { sent.push({ key: message.idempotencyKey!, to: message.to, title: message.title, body: message.body }); },
  };
  beforeEach(() => { sent.length = 0; });

  it("both kinds are emailed under Delivery", () => {
    expect(EMAIL_CATEGORY_OF["delivery-late"]).toBe("delivery");
    expect(EMAIL_CATEGORY_OF["delivery-failed"]).toBe("delivery");
  });

  it.each(["EXPIRED", "CANCELED", "REJECTED"])("a %s failure emails Fulfilment and the Managers, once each", async (status) => {
    await sync();
    await ended(status);
    await sync();
    await syncEmailCopies(db.sql, email, "https://creoms.test");
    await syncEmailCopies(db.sql, email, "https://creoms.test");
    expect(sent.map(m => m.to).sort()).toEqual(["manager@shop.test", "staff@shop.test"]);
    expect(sent[0]).toMatchObject({ title: "Delivery: Order #1" });
  });

  it("a late delivery emails Fulfilment and the Managers, once each", async () => {
    await late("past-eta");
    await sync();
    await syncEmailCopies(db.sql, email, "https://creoms.test");
    await syncEmailCopies(db.sql, email, "https://creoms.test");
    expect(sent.map(m => m.to).sort()).toEqual(["manager@shop.test", "staff@shop.test"]);
    expect(sent[0]).toMatchObject({ title: "Delivery: Order #1", body: "Order #1 for Jane Doe is late: the rider is past the estimated arrival." });
  });
});
