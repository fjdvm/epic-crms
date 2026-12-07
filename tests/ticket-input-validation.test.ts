import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { markWrong } from "@/features/order-assistant/actions";
import { escalate } from "@/features/tickets/escalate-actions";
import { addNote, putOnHold, reply } from "@/features/tickets/actions";
import { openTicket } from "@/features/tickets/new-ticket";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

const { audit, requireModule, flagAnswer } = vi.hoisted(() => ({ audit: vi.fn(), requireModule: vi.fn(), flagAnswer: vi.fn() }));
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: audit, gatewayFileStorage: {} }));
vi.mock("@/lib/portal/staff", () => ({ requireModule }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: () => db.sql, ticketsWriterDatabase: () => db.sql }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => db.sql }));
vi.mock("@/features/order-assistant/flag", () => ({ flagAnswer }));
vi.mock("@/features/notifications/ticket-seen", () => ({ markTicketSeenQuietly: vi.fn() }));

let db: TestDatabase;
beforeAll(async () => { db = await startTestDatabase(); }, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  vi.clearAllMocks();
  requireModule.mockResolvedValue({ id: "portal-id", username: "liza", name: "Liza Cruz", role: "Staff" });
  await db.sql`truncate ticket_messages, tickets, customers restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Maria Santos', 'maria@example.com')`;
  await db.sql`insert into tickets (customer_id, subject, claimed_by_id, claimed_by_name) values ('c1', 'Help', 'liza', 'Liza Cruz')`;
});

const form = (body: string, extra: Record<string, string> = {}) => {
  const f = new FormData();
  f.set("body", body);
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
};

it("refuses a Ticket number that is not one before reaching the database", async () => {
  for (const id of ["abc", "1; drop table tickets", -1, 1.5, Number.NaN] as unknown as number[]) {
    expect(await reply(id, form("Hello"))).toEqual({ ok: false, reason: "not-found" });
    expect(await addNote(id, "A note")).toEqual({ ok: false, reason: "not-found" });
    expect(await escalate(id, "other" as never, "Need help", "op")).toEqual({ ok: false, reason: "not-found" });
  }
  expect(await db.sql`select * from ticket_messages`).toHaveLength(0);
  expect(audit.mock.calls.every(([event]) => event.outcome === "failure")).toBe(true);
});

it("checks access before reading what was posted", async () => {
  requireModule.mockRejectedValueOnce(new Error("denied"));
  await expect(putOnHold(1, null as never)).rejects.toThrow("denied");
  expect(await putOnHold(1, null as never)).toEqual({ ok: false, reason: "invalid-hold-reason" });
});

it("refuses an overlong reply and keeps the Conversation unchanged", async () => {
  expect(await reply(1, form("x".repeat(5001)))).toEqual({ ok: false, reason: "message-too-long" });
  expect(await db.sql`select * from ticket_messages`).toHaveLength(0);
});

it("saves a reply without control characters or direction overrides, keeping its lines", async () => {
  const sent = await reply(1, form(" Hello\u0000 Maria\r\nThanks <3 \u202e "));
  expect(sent).toMatchObject({ ok: true });
  const [message] = await db.sql<{ body: string }[]>`select body from ticket_messages`;
  expect(message.body).toBe("Hello Maria\nThanks <3");
});

it("refuses a draft reference that is not a number as an invalid draft", async () => {
  expect(await reply(1, form("Hello", { draftId: "NaN" }))).toEqual({ ok: false, reason: "invalid-draft" });
});

it("refuses an overlong subject or description on a New ticket", async () => {
  const deps = { storefrontTicketUrl: () => "", sendEmail: vi.fn(), storage: {} as never, afterSave: vi.fn() };
  const base = { customerId: "c1", orderId: null, priority: "normal", category: "other", description: "Hi" };
  expect(await openTicket(db.sql, db.sql, null, { ...base, subject: "s".repeat(201) }, deps)).toEqual({ ok: false, reason: "subject-too-long" });
  expect(await openTicket(db.sql, db.sql, null, { ...base, subject: "Leak", description: "d".repeat(5001) }, deps)).toEqual({ ok: false, reason: "message-too-long" });
  expect(await openTicket(db.sql, db.sql, null, { ...base, subject: "Leak", customerId: "c".repeat(101) }, deps)).toEqual({ ok: false, reason: "unknown-customer" });
});

it("refuses to flag an Order assistant answer on ids that are not numbers", async () => {
  expect(await markWrong("x" as never, 1, "Wrong")).toEqual({ ok: false, reason: "This answer is not attached to this Ticket." });
  expect(flagAnswer).not.toHaveBeenCalled();
});
