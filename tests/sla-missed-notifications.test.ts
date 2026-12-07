import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { describeNotification } from "@/features/notifications/describe";
import { listNotifications, type Viewer } from "@/features/notifications/notifications";
import { syncSlaMissedEvents } from "@/features/notifications/ticket-events";

import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;

beforeAll(async () => {
  db = await startTestDatabase();
  const statements = readFileSync("docs/db/crms-schema.sql", "utf8").replace(/^--.*$/gm, "").split(";").map((s) => s.trim())
    .filter((s) => s && !/^(create role|grant|set role|reset role|revoke)/i.test(s)).map((s) => s.replace(/^(create schema \w+) authorization \w+/i, "$1"));
  for (const statement of statements) await db.sql.unsafe(statement);
  await db.sql.unsafe(readFileSync("docs/db/crms-service-levels.sql", "utf8"));
  await db.sql.unsafe(readFileSync("docs/db/crms-approvals.sql", "utf8"));
  // The migration is safe to re-run over the schema.
  await db.sql.unsafe(readFileSync("docs/db/crms-manager-emails.sql", "utf8"));
}, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate ticket_messages, tickets, customers restart identity cascade`;
  await db.sql`truncate crms.notifications, crms.seen_ticket_events, crms.ticket_sla_sync_state, crms.ticket_service_misses restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Jane Doe', 'jane@example.com')`;
});

const sync = () => syncSlaMissedEvents(db.sql, db.sql);
const viewer = (manager: boolean, tickets = true): Viewer =>
  ({ customerProfiles: false, ticketsStaffId: tickets ? "ada" : null, feedback: false, orders: false, payments: false, returns: false, manager });

/** A Customer's Ticket opened `hoursAgo`, with no Staff reply. */
async function waitingTicket(hoursAgo: number) {
  const at = new Date(Date.now() - hoursAgo * 3_600_000);
  const [row] = await db.sql<{ id: number }[]>`insert into tickets (customer_id, subject, status, created_at)
    values ('c1', 'Where is my Order?', 'open', ${at}) returning id`;
  await db.sql`insert into ticket_messages (ticket_id, sender, body, created_at) values (${row.id}, 'customer', 'first', ${at})`;
  return row.id;
}

it("raises nothing for Tickets that had already missed before the first sync", async () => {
  await waitingTicket(30);
  expect(await sync()).toEqual({ baselined: true, created: 0 });
  expect((await listNotifications(db.sql, "crms", 20, viewer(true))).notifications).toEqual([]);
});

it("alerts the Managers holding Tickets once when a Ticket misses its first reply Service level", async () => {
  await sync();
  const late = await waitingTicket(25);
  await waitingTicket(2);
  expect(await sync()).toEqual({ baselined: false, created: 1 });
  expect(await sync()).toEqual({ baselined: false, created: 0 });

  const [alert] = (await listNotifications(db.sql, "crms", 20, viewer(true))).notifications;
  expect(alert).toMatchObject({ kind: "ticket-sla-missed", ticketId: late });
  expect(describeNotification(alert)).toEqual({ text: `TKT-${late} for Jane Doe missed its first reply Service level`, href: `/tickets/${late}` });
  // Staff and people without Tickets do not see it.
  expect((await listNotifications(db.sql, "crms", 20, viewer(false))).notifications).toEqual([]);
  expect((await listNotifications(db.sql, "crms", 20, viewer(true, false))).notifications).toEqual([]);
  // The miss is stamped like the Tickets list stamps it.
  expect(await db.sql`select ticket_id, kind from crms.ticket_service_misses`).toEqual([{ ticket_id: late, kind: "first_reply" }]);
});
