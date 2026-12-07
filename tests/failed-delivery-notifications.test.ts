import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { describeNotification } from "@/features/notifications/describe";
import { viewerFor } from "@/features/notifications/load";
import { listNotifications } from "@/features/notifications/notifications";
import {
  deliveryTeam, emailDeliveryEvents, failedTicketSubject, openFailedDeliveryTicket, syncFailedDeliveryEvents, type DeliveryEvent,
} from "@/features/notifications/failed-delivery-events";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;

beforeAll(async () => {
  db = await startTestDatabase();
  const statements = readFileSync("docs/db/crms-schema.sql", "utf8")
    .replace(/^--.*$/gm, "").split(";").map((s) => s.trim())
    .filter((s) => s && !/^(create role|grant|set role|reset role|revoke)/i.test(s))
    // Reconstruct an install from before this change and run the upgrade twice.
    .filter((s) => !/^create table crms\.(seen_delivery_events|failed_delivery_sync_state)/i.test(s))
    .map((s) => s.replace(", 'delivery-failed', 'delivery-fee-paid'", ""))
    .map((s) => s.replace(/^(create schema \w+) authorization \w+/i, "$1"));
  for (const statement of statements) await db.sql.unsafe(statement);
  const migration = readFileSync("docs/db/crms-failed-delivery-notifications.sql", "utf8");
  await db.sql.unsafe(migration);
  await db.sql.unsafe(migration);
}, 60_000);

afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate customers restart identity cascade`;
  await db.sql`truncate crms.notifications, crms.seen_delivery_events restart identity cascade`;
  await db.sql`insert into neon_auth."user" (id, "emailVerified") values ('c1', true) on conflict do nothing`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Jane Doe', 'jane@example.com')`;
  await db.sql`insert into orders (customer_id, status) values ('c1', 'dispatched')`;
});

const email = vi.fn(async (events: DeliveryEvent[]) => events.map((e) => e.id));
const ticket = vi.fn(async (_event: DeliveryEvent) => 41 as number | null);
const sync = () => syncFailedDeliveryEvents(db.sql, db.sql, { email, ticket });
const viewer = (pages = ["/delivery"], role = "Staff / Employee") => viewerFor({ username: "ada", role }, pages)!;

async function lalamoveFailure(id = "fd-1", source = "lalamove") {
  await db.sql`insert into failed_deliveries (id, order_id, reason, next_step, customer_message, staff_id, staff_name, source)
    values (${id}, 1, 'Recipient unreachable', 'await-customer', 'We could not reach you.', 'lalamove', 'Lalamove', ${source})`;
}

describe("Failed-delivery notifications", () => {
  beforeEach(() => { email.mockClear(); ticket.mockClear(); ticket.mockResolvedValue(41); });

  it("a Lalamove failure alerts once, opens one Ticket and emails once", async () => {
    await lalamoveFailure();
    expect(await sync()).toEqual({ baselined: false, created: 1 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(ticket).toHaveBeenCalledTimes(1);
    expect(email).toHaveBeenCalledTimes(1);
    expect(email.mock.calls[0][0]).toMatchObject([{ id: "fd-1", kind: "failed", orderId: 1, customerName: "Jane Doe", reason: "Recipient unreachable" }]);
    const [row] = await db.sql`select ticket_id from crms.seen_delivery_events where event_id = 'fd-1'`;
    expect(row.ticket_id).toBe(41);
    const feed = await listNotifications(db.sql, "crms", 20, viewer());
    expect(feed.notifications).toMatchObject([{ kind: "delivery-failed", orderId: 1 }]);
    expect(describeNotification(feed.notifications[0])).toEqual({
      text: "Lalamove could not deliver Order #1 to Jane Doe. Waiting for the Customer: refund request or Ticket.", href: "/orders/1/failed-delivery",
    });
  });

  it("a failure Staff recorded themselves does not alert", async () => {
    await lalamoveFailure("fd-2", "staff");
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(ticket).not.toHaveBeenCalled();
  });

  it("a Ticket that could not be opened is retried on the next sync, without a second alert", async () => {
    await lalamoveFailure();
    ticket.mockResolvedValueOnce(null);
    expect(await sync()).toEqual({ baselined: false, created: 1 });
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(ticket).toHaveBeenCalledTimes(2);
    await sync();
    expect(ticket).toHaveBeenCalledTimes(2);
    expect((await listNotifications(db.sql, "crms", 20, viewer())).unread).toBe(1);
  });

  it("a paid old redelivery fee no longer alerts: redelivery is retired (2026-12-07), and the failed-delivery page shows it for review", async () => {
    await lalamoveFailure();
    await sync();
    await db.sql`insert into order_redelivery_fees (id, order_id, failed_delivery_id, amount_in_centavos, xendit_invoice_id, external_id, invoice_url, expires_at, status, paid_at, requested_by_id, requested_by_name, needs_manager_review)
      values ('fee-1', 1, 'fd-1', 14400, 'inv_1', 'redeliver-1-1', 'https://pay', now(), 'paid', now(), 'm1', 'Ana', true)`;
    expect(await sync()).toEqual({ baselined: false, created: 0 });
    expect(email).toHaveBeenCalledTimes(1);
  });

  it("Fulfilment holders and Managers with Orders see it; Orders Staff do not", async () => {
    await lalamoveFailure();
    await sync();
    expect((await listNotifications(db.sql, "crms", 20, viewer(["/orders"], "CREOMS Manager"))).unread).toBe(1);
    expect(await listNotifications(db.sql, "crms", 20, viewer(["/orders"]))).toEqual({ unread: 0, notifications: [] });
  });

  it("a storefront without the source column yet creates nothing", async () => {
    await db.sql`alter table failed_deliveries drop column source`;
    try {
      expect(await sync()).toEqual({ baselined: false, created: 0 });
    } finally {
      await db.sql`alter table failed_deliveries add column source text not null default 'staff'`;
    }
  });
});

describe("Failed-delivery Ticket", () => {
  it("opens one unclaimed high-priority Delivery Issue Ticket, audited as CREOMS, and reuses it on a retry", async () => {
    const audit = vi.fn(async () => undefined);
    const sendEmail = vi.fn(async () => undefined);
    const open = openFailedDeliveryTicket(db.sql, { writer: () => db.sql, tickets: () => db.sql, audit, open: { storefrontTicketUrl: (id) => `https://shop/t/${id}`, sendEmail } });
    const event: DeliveryEvent = { id: "fd-1", kind: "failed", orderId: 1, customerId: "c1", customerName: "Jane Doe", reason: "Recipient unreachable" };
    const id = await open(event);
    expect(id).toEqual(expect.any(Number));
    const [row] = await db.sql`select subject, priority, category, claimed_by_id, order_id from tickets where id = ${id}`;
    expect(row).toEqual({ subject: failedTicketSubject(1), priority: "high", category: "Delivery Issue", claimed_by_id: null, order_id: 1 });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "ticket.opened", actor: { type: "process", id: "creoms", display_name: "CREOMS" } }));
    const [{ body }] = await db.sql`select body from ticket_messages where ticket_id = ${id}`;
    expect(body).toContain("Your payment is safe and nothing has been refunded yet. Open your order to request a refund, or reply here.");
    expect(body).not.toMatch(/cancel it/);
    expect(await open(event)).toBe(id);
    expect((await db.sql`select count(*)::int as n from tickets`)[0].n).toBe(1);
  });
});

describe("Failed-delivery email", () => {
  it("goes to Fulfilment holders and every Manager-level person with an email", () => {
    expect(deliveryTeam([
      { id: "u1", role: "Staff / Employee", email: "staff@shop.ph", modules: ["Fulfilment"] },
      { id: "u2", role: "CEO", email: "ceo@shop.ph", modules: [] },
      { id: "u3", role: "Staff / Employee", email: "orders@shop.ph", modules: ["Orders"] },
      { id: "u4", role: "Admin", modules: [] },
      { id: "u5", role: "VP", email: "vp@shop.ph", modules: ["Orders"] },
    ]).map((p) => p.id)).toEqual(["u1", "u2", "u5"]);
  });

  it("sends once per person with a stable key, and a failure leaves the event to retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const send = vi.fn(async (_email: { to: string; idempotencyKey?: string; title: string }) => undefined);
    const recipients = async () => [{ id: "u1", role: "Manager", email: "m@shop.ph", modules: [] }];
    const event: DeliveryEvent = { id: "fd-1", kind: "failed", orderId: 7, customerId: "c1", customerName: "Jane Doe", reason: "Recipient unreachable" };
    expect(await emailDeliveryEvents([event], { recipients, send, appUrl: "https://creoms.test" })).toEqual(["fd-1"]);
    expect(send.mock.calls[0][0]).toMatchObject({ title: "Order #7: Lalamove could not deliver it", idempotencyKey: "delivery-event:fd-1:u1" });
    expect((send.mock.calls[0][0] as unknown as { body: string }).body).toContain("Waiting for the Customer: refund request or Ticket.");
    expect((send.mock.calls[0][0] as unknown as { body: string }).body).not.toMatch(/waiting for a Manager/);
    send.mockRejectedValueOnce(new Error("down"));
    expect(await emailDeliveryEvents([event], { recipients, send, appUrl: "https://creoms.test" })).toEqual([]);
  });
});
