import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { EMAIL_MAX_ATTEMPTS, syncEmailCopies, type EmailCopies } from "@/features/notifications/email-copies";
import { saveEmailPreference } from "@/features/notifications/email-preferences";
import { markTicketSeen } from "@/features/notifications/ticket-seen";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

type Person = Awaited<ReturnType<EmailCopies["recipients"]>>[number];

let db: TestDatabase;
let staff: Person[];
/** What the gateway sent, one email per idempotency key, as the real notifications service does. */
const sent = new Map<string, { to: string; title: string; body: string; link: string }>();
let calls = 0;
let failing = false;
const email: EmailCopies = {
  recipients: async () => staff,
  async send(message) {
    calls++;
    if (failing) throw new Error("gateway offline");
    if (!sent.has(message.idempotencyKey!)) sent.set(message.idempotencyKey!, { to: message.to, title: message.title, body: message.body, link: message.button.link });
  },
};
const sync = (port: EmailCopies = email) => syncEmailCopies(db.sql, port, "https://creoms.test");
const copies = () => db.sql<{ user_id: string; status: string; reason: string | null }[]>`
  select user_id, status, reason from crms.email_copies order by user_id`;
const audits = () => db.sql<{ event: { action: string; operationId: string; metadata: Record<string, unknown>; target: { id: string } } }[]>`
  select event from crms.pending_audit_records order by created_at`;

beforeAll(async () => {
  db = await startTestDatabase();
  const statements = readFileSync("docs/db/crms-schema.sql", "utf8").replace(/^--.*$/gm, "").split(";").map(s => s.trim())
    .filter(s => s && !/^(create role|grant|set role|reset role|revoke)/i.test(s)).map(s => s.replace(/^(create schema \w+) authorization \w+/i, "$1"));
  for (const statement of statements) await db.sql.unsafe(statement);
  await db.sql.unsafe(readFileSync("docs/db/crms-pending-audit.sql", "utf8"));
  // Safe to re-run.
  await db.sql.unsafe(readFileSync("docs/db/crms-email-copies.sql", "utf8"));
}, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate crms.notifications, crms.email_preferences, crms.pending_audit_records restart identity cascade`;
  sent.clear(); calls = 0; failing = false;
  staff = [
    { id: "ada", username: "ada.staff", email: "ada@shop.test", name: "Ada Cruz", role: "CREOMS Manager", modules: ["Orders", "Returns"] },
    { id: "ben", username: "ben.staff", email: "ben@shop.test", name: "Ben Reyes", role: "Staff / Employee", modules: ["Returns"] },
  ];
});

const returnRequested = () => db.sql`insert into crms.notifications (kind, customer_id, customer_name, return_id)
  values ('return-requested', 'c1', 'Jane Doe', 8)`;

it("emails each person who sees the alert once, with the number, name, reason and an Open in CREOMS link", async () => {
  await returnRequested();
  await sync();
  expect([...sent.values()].map(m => m.to).sort()).toEqual(["ada@shop.test", "ben@shop.test"]);
  expect(sent.get("creoms.email.1.ada")).toEqual({ to: "ada@shop.test", title: "Returns: RMA-8",
    body: "Jane Doe requested Return RMA-8", link: "https://creoms.test/refund-requests#return-8" });
  expect((await copies()).map(c => c.status)).toEqual(["sent", "sent"]);
});

it("a retry sends no second email: the message id is stable and a sent copy is never sent again", async () => {
  await returnRequested();
  await Promise.all([sync(), sync(), sync()]);
  await sync();
  expect(sent.size).toBe(2);
  // A send whose answer was lost is retried with the same id, which the gateway sends once.
  await db.sql`update crms.email_copies set status = 'pending', last_attempt_at = null`;
  await sync();
  expect(sent.size).toBe(2);
  expect([...sent.keys()].sort()).toEqual(["creoms.email.1.ada", "creoms.email.1.ben"]);
});

it("skips a person who lost the Module before the send", async () => {
  await returnRequested();
  await sync({ ...email, send: async () => { throw new Error("gateway offline"); } });
  staff = [staff[0], { ...staff[1], modules: ["Orders"] }];
  await db.sql`update crms.email_copies set last_attempt_at = null`;
  await sync();
  expect([...sent.values()].map(m => m.to)).toEqual(["ada@shop.test"]);
  expect((await copies()).find(c => c.user_id === "ben")).toMatchObject({ status: "skipped", reason: "no-module" });
});

it("skips a deactivated person, whom the Portal no longer lists", async () => {
  await returnRequested();
  await sync({ ...email, send: async () => { throw new Error("gateway offline"); } });
  staff = [staff[0]];
  await db.sql`update crms.email_copies set last_attempt_at = null`;
  await sync();
  expect([...sent.values()].map(m => m.to)).toEqual(["ada@shop.test"]);
  expect((await copies()).find(c => c.user_id === "ben")).toMatchObject({ status: "skipped", reason: "deactivated" });
});

it("skips a person who muted the category, and emails them again once they turn it back on", async () => {
  await saveEmailPreference(db.sql, "ben", "returns", true);
  await returnRequested();
  await sync();
  expect([...sent.values()].map(m => m.to)).toEqual(["ada@shop.test"]);
  expect((await copies()).find(c => c.user_id === "ben")).toMatchObject({ status: "skipped", reason: "muted" });

  await saveEmailPreference(db.sql, "ben", "returns", false);
  await db.sql`insert into crms.notifications (kind, customer_id, customer_name, return_id) values ('return-requested', 'c2', 'Joe Lim', 9)`;
  await sync();
  expect(sent.has("creoms.email.2.ben")).toBe(true);
});

it("never emails a New Order or a New Customer alert", async () => {
  await db.sql`insert into crms.notifications (kind, customer_id, customer_name, order_id)
    values ('order-placed', 'c1', 'Jane Doe', 1), ('order-delivery-fee', 'c1', 'Jane Doe', 2), ('new-customer', 'c1', 'Jane Doe', null)`;
  staff = [{ ...staff[0], modules: ["Orders", "Customer Profiles"] }];
  await sync();
  expect(sent.size).toBe(0);
  expect(await copies()).toEqual([]);
});

it("sends Manager-only alerts to Manager-level Roles only", async () => {
  await db.sql`insert into crms.notifications (kind, customer_id, customer_name, order_id) values ('order-overdue', 'c1', 'Jane Doe', 3)`;
  staff = [staff[0], { ...staff[1], modules: ["Orders"] }];
  await sync();
  expect([...sent.values()]).toEqual([{ to: "ada@shop.test", title: "Orders & cancellations: Order #3",
    body: "Order #3 from Jane Doe is Overdue to confirm", link: "https://creoms.test/orders/3" }]);
});

it("leaves the escalation note out of the email", async () => {
  staff = [{ ...staff[0], modules: ["Tickets"] }];
  await db.sql`insert into crms.notifications (kind, customer_id, customer_name, ticket_id, detail)
    values ('ticket-escalated', 'c1', 'Jane Doe', 7, ${db.sql.json({ by: "Ben Reyes", reason: "refund", note: "Call her on 0917 555 0101" })})`;
  await sync();
  const [message] = [...sent.values()];
  expect(message.title).toBe("Tickets: TKT-7");
  expect(message.body).toMatch(/^Ben Reyes escalated TKT-7 for Jane Doe: /);
  expect(message.body).not.toContain("0917");
});

it("records each outcome once in the audit trail, with no email address", async () => {
  await returnRequested();
  await sync(); await sync();
  const events = (await audits()).map(r => r.event);
  expect(events.map(e => [e.action, e.target.id, e.operationId]).sort()).toEqual([
    ["staff_email.sent", "ada", "creoms.email.1.ada"], ["staff_email.sent", "ben", "creoms.email.1.ben"]]);
  expect(JSON.stringify(events)).not.toContain("@shop.test");
});

it("retries a refused send and records it failed, once, after the last attempt", async () => {
  staff = [staff[1]];
  await returnRequested();
  failing = true;
  for (let i = 0; i < EMAIL_MAX_ATTEMPTS + 2; i++) {
    await sync();
    await db.sql`update crms.email_copies set last_attempt_at = null`;
  }
  expect(calls).toBe(EMAIL_MAX_ATTEMPTS);
  expect(await copies()).toEqual([{ user_id: "ben", status: "failed", reason: "gateway offline" }]);
  const events = (await audits()).map(r => r.event);
  expect(events.map(e => e.action)).toEqual(["staff_email.failed"]);
  expect(events[0].metadata).toMatchObject({ reason: "gateway offline", attempts: EMAIL_MAX_ATTEMPTS });
});

it("sends nothing, and keeps the work, while the Portal cannot list the recipients", async () => {
  await returnRequested();
  await sync({ ...email, recipients: async () => { throw new Error("Portal offline"); } });
  expect(sent.size).toBe(0);
  await sync();
  expect(sent.size).toBe(2);
});

it("never emails an alert that was already old when the email copies first saw it", async () => {
  await db.sql`insert into crms.notifications (kind, customer_id, customer_name, return_id, created_at)
    values ('return-requested', 'c1', 'Jane Doe', 8, now() - interval '2 hours')`;
  await sync();
  expect(sent.size).toBe(0);
  expect(await db.sql`select 1 from crms.email_copy_audiences`).toHaveLength(1);
});

it("emails an escalation to each Manager it alerts, the CEO included (#918)", async () => {
  staff = [
    { id: "ceo", username: "ceo.user", email: "ceo@shop.test", name: "Carla Owner", role: "CEO", modules: ["Tickets"] },
    { id: "gm", username: "gm.user", email: "gm@shop.test", name: "Gil Manager", role: "General Manager", modules: ["Tickets"] },
    { id: "ben", username: "ben.staff", email: "ben@shop.test", name: "Ben Reyes", role: "Staff / Employee", modules: ["Tickets"] },
  ];
  for (const to of ["ceo.user", "gm.user"]) {
    await db.sql`insert into crms.notifications (kind, customer_id, customer_name, ticket_id, recipient_id, detail)
      values ('ticket-escalated', 'c1', 'Jane Doe', 5, ${to}, ${db.sql.json({ reason: "refund", note: "Needs a Manager", by: "Ben Reyes" })})`;
  }
  await sync();
  expect([...sent.values()].map(m => m.to).sort()).toEqual(["ceo@shop.test", "gm@shop.test"]);
  expect([...sent.values()][0].title).toBe("Tickets: TKT-5");
});

it("emails low Feedback and a missed Service level only to Manager-level Roles (#918)", async () => {
  staff = [
    { id: "vp", username: "vp.user", email: "vp@shop.test", name: "Vic VP", role: "VP", modules: ["Dashboard", "Tickets"] },
    { id: "ben", username: "ben.staff", email: "ben@shop.test", name: "Ben Reyes", role: "Staff / Employee", modules: ["Dashboard", "Tickets"] },
  ];
  await db.sql`insert into crms.notifications (kind, customer_id, customer_name, order_id, rating) values ('feedback-low', 'c1', 'Jane Doe', 12, 2)`;
  await db.sql`insert into crms.notifications (kind, customer_id, customer_name, ticket_id, detail)
    values ('ticket-sla-missed', 'c1', 'Jane Doe', 7, ${db.sql.json({ target: "resolve" })})`;
  await sync();
  expect([...sent.values()].map(m => `${m.to} ${m.title}`).sort()).toEqual(["vp@shop.test Approvals: Order #12", "vp@shop.test Tickets: TKT-7"]);
  expect((await copies()).filter(c => c.user_id === "ben")).toEqual([{ user_id: "ben", status: "skipped", reason: "not-manager" }]);
});

describe("Ticket emails (#917)", () => {
  const sam: Person = { id: "sam", username: "sam.staff", email: "sam@shop.test", name: "Sam Tan", role: "Staff / Employee", modules: ["Tickets"] };
  const message = (claimer: string | null = "sam.staff") => db.sql`insert into crms.notifications (kind, customer_id, customer_name, ticket_id, recipient_id)
    values ('ticket-message', 'c1', 'Jane Doe', 7, ${claimer})`;
  const toSam = () => [...sent.entries()].filter(([, m]) => m.to === "sam@shop.test").map(([key]) => key);

  beforeEach(async () => {
    await db.sql`truncate crms.ticket_seen`;
    staff = [sam];
  });

  it("ten Customer Messages in a burst send the Claimer one email", async () => {
    for (let i = 0; i < 5; i++) await message();
    await sync();
    for (let i = 0; i < 5; i++) await message();
    await sync(); await sync();
    // A later Message waits a minute behind an earlier one still being sent; let every copy be tried again.
    await db.sql`update crms.email_copies set last_attempt_at = null where status = 'pending'`;
    await sync();
    expect(toSam()).toEqual(["creoms.email.1.sam"]);
    expect(sent.get("creoms.email.1.sam")).toMatchObject({ title: "Tickets: TKT-7", link: "https://creoms.test/tickets/7" });
    expect((await copies()).filter((c) => c.status === "skipped").map((c) => c.reason)).toEqual(Array(9).fill("burst"));
  });

  it("ten Messages raised before one sync still send one email", async () => {
    for (let i = 0; i < 10; i++) await message();
    for (let i = 0; i < 3; i++) {
      await sync();
      await db.sql`update crms.email_copies set last_attempt_at = null where status = 'pending'`;
    }
    expect(toSam()).toEqual(["creoms.email.1.sam"]);
    expect(await db.sql`select 1 from crms.email_copies where status = 'pending'`).toHaveLength(0);
  });

  it("after the recipient opens the Ticket, the next Message emails again", async () => {
    await message(); await sync();
    await message(); await sync();
    expect(toSam()).toHaveLength(1);
    await markTicketSeen(db.sql, 7, "sam");
    await message(); await sync();
    expect(toSam()).toEqual(["creoms.email.1.sam", "creoms.email.3.sam"]);
  });

  it("after the recipient replies, the next Message emails again; a reply on another Ticket does not count", async () => {
    await message(); await sync();
    await markTicketSeen(db.sql, 8, "sam");
    await message(); await sync();
    expect(toSam()).toHaveLength(1);
    // The reply action marks the Ticket seen once the reply is sent.
    await markTicketSeen(db.sql, 7, "sam");
    await message(); await sync();
    expect(toSam()).toEqual(["creoms.email.1.sam", "creoms.email.3.sam"]);
  });

  it("an Unclaimed Ticket's Message emails every assignable Tickets person, each once per burst", async () => {
    const mia: Person = { ...sam, id: "mia", username: "mia.gm", email: "mia@shop.test", name: "Mia Go", role: "General Manager" };
    staff = [sam, mia];
    await message(null); await message(null);
    await sync();
    await db.sql`update crms.email_copies set last_attempt_at = null where status = 'pending'`;
    await sync();
    expect([...sent.keys()].sort()).toEqual(["creoms.email.1.mia", "creoms.email.1.sam"]);
  });

  it("CEO, VP and Admin get no Ticket email, though they hold the Tickets Module", async () => {
    const owners = ["CEO", "VP", "Admin"].map((role): Person => ({ ...sam, id: role, username: role, email: `${role}@shop.test`, role }));
    const manager: Person = { ...sam, id: "mgr", username: "mgr", email: "mgr@shop.test", role: "CREOMS Manager" };
    staff = [...owners, manager];
    await db.sql`insert into crms.notifications (kind, customer_id, customer_name, ticket_id) values
      ('ticket-new', 'c1', 'Jane Doe', 7), ('ticket-message', 'c1', 'Jane Doe', 7), ('ticket-not-fixed', 'c1', 'Jane Doe', 7)`;
    await sync();
    expect([...sent.values()].map((m) => m.to)).toEqual(["mgr@shop.test", "mgr@shop.test", "mgr@shop.test"]);
    expect((await copies()).filter((c) => c.user_id !== "mgr").map((c) => c.reason)).toEqual(Array(9).fill("not-assignable"));
  });

  it("a move emails the new Claimer only", async () => {
    const lee: Person = { ...sam, id: "lee", username: "lee.staff", email: "lee@shop.test", name: "Lee Uy" };
    staff = [sam, lee];
    const detail = (side: "new" | "previous") => db.sql.json({ side, from: "Sam Tan", to: "Lee Uy", by: "Mia Go", reason: "Sam is away", count: 1 });
    await db.sql`insert into crms.notifications (kind, customer_id, customer_name, ticket_id, recipient_id, detail) values
      ('ticket-reassigned', 'c1', 'Jane Doe', 7, 'sam.staff', ${detail("previous")}),
      ('ticket-reassigned', 'c1', 'Jane Doe', 7, 'lee.staff', ${detail("new")})`;
    await sync();
    expect([...sent.values()].map((m) => m.to)).toEqual(["lee@shop.test"]);
  });
});
