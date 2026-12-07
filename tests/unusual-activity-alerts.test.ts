import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The cron must never ask a model: any AI call fails the test.
const modelCalls = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/lib/ai/structured", () => ({
  configuredStructuredModels: () => { modelCalls.count++; return []; },
  structuredOutput: async () => { modelCalls.count++; throw new Error("no AI from the cron"); },
}));
vi.mock("ai", async (actual) => ({
  ...(await actual<typeof import("ai")>()),
  generateText: async () => { modelCalls.count++; throw new Error("no AI from the cron"); },
  generateObject: async () => { modelCalls.count++; throw new Error("no AI from the cron"); },
}));

import { describeNotification } from "@/features/notifications/describe";
import { syncEmailCopies, type EmailCopies } from "@/features/notifications/email-copies";
import { EMAIL_CATEGORIES } from "@/features/notifications/email-categories";
import { syncUnusualActivityAlerts } from "@/features/notifications/unusual-activity-events";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

type Person = Awaited<ReturnType<EmailCopies["recipients"]>>[number];

let db: TestDatabase;
const now = new Date();
const sent: { key: string; to: string; title: string; body: string; link: string }[] = [];
let people: Person[];
const email: EmailCopies = {
  recipients: async () => people,
  async send(message) {
    if (!sent.some((m) => m.key === message.idempotencyKey)) {
      sent.push({ key: message.idempotencyKey!, to: message.to, title: message.title, body: message.body, link: message.button.link });
    }
  },
};
const run = async () => {
  const result = await syncUnusualActivityAlerts(db.sql, db.sql, now);
  await syncEmailCopies(db.sql, email, "https://creoms.test");
  return result;
};

beforeAll(async () => {
  db = await startTestDatabase();
  const statements = readFileSync("docs/db/crms-schema.sql", "utf8").replace(/^--.*$/gm, "").split(";").map(s => s.trim())
    .filter(s => s && !/^(create role|grant|set role|reset role|revoke)/i.test(s))
    // Reconstruct an install from before this change and run the upgrade twice.
    .filter(s => !/^create table crms\.unusual_activity_alerts/i.test(s))
    .map(s => s.replace(", 'unusual-activity'", ""))
    .map(s => s.replace(/^(create schema \w+) authorization \w+/i, "$1"));
  for (const statement of statements) await db.sql.unsafe(statement);
  await db.sql.unsafe(readFileSync("docs/db/crms-pending-audit.sql", "utf8"));
  await db.sql.unsafe(readFileSync("docs/db/crms-email-copies.sql", "utf8"));
  await db.sql.unsafe(readFileSync("docs/db/crms-unusual-activity.sql", "utf8"));
  const migration = readFileSync("docs/db/crms-unusual-activity-alerts.sql", "utf8");
  await db.sql.unsafe(migration);
  await db.sql.unsafe(migration);
}, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate customers restart identity cascade`;
  await db.sql`truncate crms.notifications, crms.unusual_activity_alerts, crms.pending_audit_records restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Jane Doe', 'jane@example.com')`;
  sent.length = 0;
  modelCalls.count = 0;
  people = [
    { id: "ben", username: "ben", email: "ben@shop.test", name: "Ben Reyes", role: "Staff / Employee", modules: ["Returns"] },
    { id: "ada", username: "ada", email: "ada@shop.test", name: "Ada Cruz", role: "CREOMS Manager", modules: ["Returns", "Payments"] },
    { id: "fay", username: "fay", email: "fay@shop.test", name: "Fay Lim", role: "Staff / Employee", modules: ["Fulfilment", "Payments"] },
  ];
});

async function returned(product = "Ube") {
  const [order] = await db.sql<{ id: number }[]>`insert into orders (customer_id, status) values ('c1', 'delivered') returning id`;
  const [r] = await db.sql<{ id: number }[]>`insert into order_returns (order_id, reason, amount_in_centavos, requested_at, status)
    values (${order.id}, 'damaged', 100, ${now}, 'requested') returning id`;
  const [line] = await db.sql<{ id: number }[]>`insert into order_lines (order_id, product_name) values (${order.id}, ${product}) returning id`;
  await db.sql`insert into order_return_items (return_id, order_line_id, product_name, size_label, quantity, price_in_centavos)
    values (${r.id}, ${line.id}, ${product}, '1', 1, 100)`;
  return r.id;
}
const spike = async (count: number) => { for (let i = 0; i < count; i++) await returned(); };

describe("Unusual activity alerts (#921)", () => {
  it("a new card alerts and emails once, to everyone holding its Module", async () => {
    await spike(3);
    expect(await run()).toMatchObject({ created: 1 });
    const [alert] = await db.sql<{ kind: string; customer_name: string; detail: { card: string; module: string; summary: string } }[]>`
      select kind, customer_name, detail from crms.notifications`;
    expect(alert).toMatchObject({ kind: "unusual-activity", customer_name: "Returns of Ube",
      detail: { card: "return-spike:Ube", module: "Returns", summary: "3 Returns for Ube in the last 7 days" } });
    expect(sent.map((m) => m.to).sort()).toEqual(["ada@shop.test", "ben@shop.test"]);
    expect(sent[0]).toMatchObject({ title: "Unusual activity: Returns of Ube", link: "https://creoms.test/refund-requests" });
    expect(sent[0].body).toBe("3 Returns for Ube in the last 7 days. Return #1, Return #2, Return #3.");
  });

  it("the same numbers again send nothing", async () => {
    await spike(3);
    await run();
    expect(await run()).toMatchObject({ created: 0 });
    expect(await db.sql`select 1 from crms.notifications`).toHaveLength(1);
    expect(sent).toHaveLength(2);
  });

  it("worse numbers alert and email again; better numbers do not", async () => {
    await spike(3);
    await run();
    await returned();
    expect(await run()).toMatchObject({ created: 1 });
    expect(sent).toHaveLength(4);
    expect(sent.at(-1)!.body).toContain("4 Returns for Ube");
    // One Return declined: 3 is not worse than the 4 already alerted.
    await db.sql`update order_returns set status = 'declined' where id = 4`;
    expect(await run()).toMatchObject({ created: 0 });
    expect(sent).toHaveLength(4);
  });

  it("a card that stopped showing alerts as new when it comes back", async () => {
    await spike(3);
    await run();
    await db.sql`update order_returns set status = 'declined' where id = 3`;
    expect(await run()).toMatchObject({ created: 0 });
    expect(await db.sql`select 1 from crms.unusual_activity_alerts`).toHaveLength(0);
    await db.sql`update order_returns set status = 'requested' where id = 3`;
    expect(await run()).toMatchObject({ created: 1 });
  });

  it("sends Orders and Payments cards only to Manager-level Roles holding the Module", async () => {
    await db.sql.unsafe(`create table order_refunds (id text primary key, order_id integer not null references orders (id),
      status text not null, updated_at timestamptz not null default now())`);
    try {
      const [order] = await db.sql<{ id: number }[]>`insert into orders (customer_id, status) values ('c1', 'cancelled') returning id`;
      await db.sql`insert into order_refunds (id, order_id, status, updated_at) values ('rf-1', ${order.id}, 'pending', ${new Date(+now - 25 * 3600_000)})`;
      expect(await run()).toMatchObject({ created: 1 });
      expect(sent.map((m) => m.to)).toEqual(["ada@shop.test"]);
      expect(sent[0]).toMatchObject({ title: "Unusual activity: Refunds On its way", link: "https://creoms.test/transactions?tab=refund&period=all" });
      expect(sent[0].body).toBe(`1 refund has been On its way for more than 24 hours: check them with Xendit. Order #${order.id}.`);
    } finally {
      await db.sql`drop table order_refunds`;
    }
  });

  it("never asks a model, and the bell text is the fixed rule", async () => {
    await spike(3);
    await run();
    expect(modelCalls.count).toBe(0);
    const [n] = await db.sql<{ detail: never }[]>`select detail from crms.notifications`;
    expect(describeNotification({ id: "1", kind: "unusual-activity", customerId: "", customerName: "Returns of Ube", ticketId: null,
      orderId: null, rating: null, returnId: null, detail: n.detail, createdAt: now, read: false }))
      .toEqual({ text: "Unusual activity: 3 Returns for Ube in the last 7 days", href: "/refund-requests" });
  });

  it("offers the Unusual activity mute to whoever can get the cards", () => {
    const shown = (modules: string[], manager: boolean) => EMAIL_CATEGORIES.find((c) => c.id === "unusual-activity")!.shownTo({ modules, manager });
    expect(shown(["Returns"], false)).toBe(true);
    expect(shown(["Fulfilment"], false)).toBe(true);
    expect(shown(["Payments", "Orders"], false)).toBe(false);
    expect(shown(["Payments"], true)).toBe(true);
    expect(shown(["Dashboard"], true)).toBe(false);
  });
});
