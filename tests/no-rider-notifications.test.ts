import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { describeNotification } from "@/features/notifications/describe";
import { viewerFor } from "@/features/notifications/load";
import { listNotifications, type Viewer } from "@/features/notifications/notifications";
import { emailNoRider, syncNoRiderEvents } from "@/features/notifications/no-rider-events";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;

beforeAll(async () => {
  db = await startTestDatabase();
  const statements = readFileSync("docs/db/crms-schema.sql", "utf8")
    .replace(/^--.*$/gm, "").split(";").map(s => s.trim())
    .filter(s => s && !/^(create role|grant|set role|reset role|revoke)/i.test(s))
    // Reconstruct an install from before this change and run the upgrade twice.
    .filter(s => !/^create table crms\.(seen_no_rider|no_rider_sync_state)/i.test(s))
    .map(s => s.replace(", 'delivery-no-rider'", ""))
    .map(s => s.replace(/^(create schema \w+) authorization \w+/i, "$1"));
  for (const statement of statements) await db.sql.unsafe(statement);
  const migration = readFileSync("docs/db/crms-no-rider-notifications.sql", "utf8");
  await db.sql.unsafe(migration);
  await db.sql.unsafe(migration);
}, 60_000);

afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate customers restart identity cascade`;
  await db.sql`truncate crms.notifications, crms.seen_no_rider, crms.no_rider_sync_state restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Jane Doe', 'jane@example.com')`;
  await db.sql`insert into orders (customer_id, status) values ('c1', 'preparing')`;
});

const email = vi.fn(async (bookings: { bookingId: string; orderId: number }[]) => bookings.map(b => b.bookingId));
const sync = () => syncNoRiderEvents(db.sql, db.sql, email);
const viewer = (pages = ["/delivery"]) => viewerFor({ username: "ada" }, pages)!;
async function noRider(id = "LL1") {
  await db.sql`insert into order_lalamove_bookings (id, order_id, status, price_in_centavos, booked_by_id, booked_by_name, no_rider_at)
    values (${id}, 1, 'EXPIRED', 10500, 's1', 'Ana', now())`;
}

describe("No-rider notifications", () => {
  beforeEach(() => { email.mockClear(); });

  it("the first sync baselines existing no-rider bookings without alerting", async () => {
    await noRider();
    expect(await sync()).toEqual({ baselined: true, created: 0 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(email).not.toHaveBeenCalled();
  });

  it("a new no-rider booking creates one delivery-no-rider notification and emails once", async () => {
    await sync();
    await noRider();
    expect(await sync()).toEqual({ baselined: false, created: 1 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(email).toHaveBeenCalledTimes(1);
    expect(email).toHaveBeenCalledWith([{ bookingId: "LL1", orderId: 1 }]);
    const feed = await listNotifications(db.sql, "crms", 20, viewer());
    expect(feed.notifications).toMatchObject([{ kind: "delivery-no-rider", orderId: 1 }]);
    expect(describeNotification(feed.notifications[0])).toEqual({
      text: "No rider took Order #1. It is back in To ship: book Lalamove again or use a manual courier.", href: "/delivery/1",
    });
  });

  it("only Fulfilment holders see it", async () => {
    await sync();
    await noRider();
    await sync();
    expect((await listNotifications(db.sql, "crms", 20, viewer())).unread).toBe(1);
    const ordersOnly: Viewer = viewer(["/orders"]);
    expect(ordersOnly.fulfilment).toBe(false);
    expect(await listNotifications(db.sql, "crms", 20, ordersOnly)).toEqual({ unread: 0, notifications: [] });
  });

  it("the migration starts the ledger, so a no-rider booking saved before CREOMS deploys still alerts", async () => {
    await db.sql.unsafe(readFileSync("docs/db/crms-no-rider-notifications.sql", "utf8"));
    await noRider();
    expect(await sync()).toEqual({ baselined: false, created: 1 });
    expect(email).toHaveBeenCalledWith([{ bookingId: "LL1", orderId: 1 }]);
  });

  it("an email that failed is sent on the next sync, and a sent one never again", async () => {
    await sync();
    await noRider();
    email.mockResolvedValueOnce([]);
    expect(await sync()).toEqual({ baselined: false, created: 1 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(email).toHaveBeenCalledTimes(2);
    expect(email).toHaveBeenLastCalledWith([{ bookingId: "LL1", orderId: 1 }]);
    await sync();
    expect(email).toHaveBeenCalledTimes(2);
  });

  it("a storefront without the column yet creates nothing", async () => {
    await db.sql`alter table order_lalamove_bookings drop column no_rider_at`;
    try {
      expect(await sync()).toEqual({ baselined: false, created: 0 });
    } finally {
      await db.sql`alter table order_lalamove_bookings add column no_rider_at timestamptz`;
    }
  });
});

describe("No-rider email", () => {
  it("emails every Fulfilment holder with an email, whatever their Role, and skips the others", async () => {
    const send = vi.fn(async (_email: { to: string }) => undefined);
    const recipients = async () => [
      { id: "u1", role: "Staff / Employee", email: "staff@shop.ph", modules: ["Fulfilment"] },
      { id: "u2", role: "CREOMS Manager", email: "manager@shop.ph", modules: ["Orders", "Fulfilment"] },
      { id: "u3", role: "Staff / Employee", email: "orders@shop.ph", modules: ["Orders"] },
      { id: "u4", role: "Staff / Employee", modules: ["Fulfilment"] },
    ];
    expect(await emailNoRider([{ bookingId: "LL1", orderId: 7 }], { recipients, send, appUrl: "https://creoms.test" })).toEqual(["LL1"]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith({
      to: "staff@shop.ph",
      title: "Order #7: no Lalamove rider",
      body: "Lalamove found no rider for Order #7, so it is back in To ship. Book Lalamove again or dispatch it with a manual courier.",
      button: { label: "Open the Delivery page", link: "https://creoms.test/delivery/7" },
      idempotencyKey: "no-rider:LL1:u1",
    });
    expect(send.mock.calls.map(([e]) => e.to)).toEqual(["staff@shop.ph", "manager@shop.ph"]);
  });

  it("one failed email does not stop the others, and leaves the booking to retry", async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue(undefined);
    const recipients = async () => [
      { id: "u1", email: "a@shop.ph", modules: ["Fulfilment"] },
      { id: "u2", email: "b@shop.ph", modules: ["Fulfilment"] },
    ];
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(emailNoRider([{ bookingId: "LL1", orderId: 7 }], { recipients, send, appUrl: "https://creoms.test" })).resolves.toEqual([]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("recipients that cannot be read leave every booking to retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const recipients = async () => { throw new Error("Portal down"); };
    expect(await emailNoRider([{ bookingId: "LL1", orderId: 7 }], { recipients, send: vi.fn(), appUrl: "https://creoms.test" })).toEqual([]);
  });
});
