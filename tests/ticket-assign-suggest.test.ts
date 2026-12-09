import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { latestAssigneeSuggestion, recordAssigneeDecision, suggestAssignee, type AssignCandidate } from "@/features/tickets/assign-suggest";

import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;
const mara = { id: "mara", name: "Mara Reyes" };

const team: AssignCandidate[] = [
  { id: "liza", name: "Liza Cruz", role: "staff", open: 4 },
  { id: "rhea", name: "Rhea Lim", role: "staff", open: 1 },
  { id: "mara", name: "Mara Reyes", role: "manager", open: 2 },
];

beforeAll(async () => {
  db = await startTestDatabase();
  await db.sql`create schema crms`;
  await db.sql.unsafe(readFileSync("docs/db/crms-ticket-assign-suggestions.sql", "utf8"));
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.sql`truncate ticket_messages, tickets, customers restart identity cascade`;
  await db.sql`truncate crms.ticket_assign_suggestions`;
  await db.sql`insert into customers (id, full_name, first_name, email) values ('c1', 'Maria Santos', 'Maria', 'maria@example.com')`;
});

async function ticket(opts: { status?: string; category?: string; claimedBy?: string | null } = {}) {
  const [row] = await db.sql<{ id: number }[]>`
    insert into tickets (customer_id, subject, status, category, claimed_by_id, claimed_by_name)
    values ('c1', 'Leaking pouch', ${opts.status ?? "open"}, ${opts.category ?? "Delivery Issue"}, ${opts.claimedBy ?? null}, ${opts.claimedBy ?? null})
    returning id`;
  await db.sql`insert into ticket_messages (ticket_id, sender, body) values (${row.id}, 'customer', 'Hi, I am Maria Santos. Liza Cruz helped me last time. It leaks!')`;
  await db.sql`insert into ticket_messages (ticket_id, sender, body, internal, author_name) values (${row.id}, 'staff', 'SECRET note', true, 'Liza')`;

  return row.id;
}

/** Earlier Tickets: Liza closed two Delivery Issues, one of them for this Customer. */
async function history() {
  await db.sql`insert into tickets (customer_id, subject, status, category, claimed_by_id) values
    ('c1', 'Old one', 'completed', 'Delivery Issue', 'liza'),
    ('c1', 'Older one', 'resolved', 'Delivery Issue', 'liza')`;
}

const deps = () => ({ tickets: db.sql, crms: db.sql });
const model = (complete: (s: string, u: string) => Promise<unknown>) => [{ model: "m1", complete }];

describe("AI-suggested assignee", () => {
  it("sends the Ticket and the team by letter only, never a name, email or internal note", async () => {
    await history();
    const id = await ticket();
    const complete = vi.fn(async (_system: string, _user: string) => ({ candidate: "a", why: "They know Delivery Issue Tickets and this customer." }));

    const result = await suggestAssignee(deps(), mara, id, team, model(complete), "op1");

    expect(result.ok && result.suggestion).toMatchObject({ suggestedId: "liza", suggestedName: "Liza Cruz", byRule: false, model: "m1" });
    const sent = complete.mock.calls[0][1] as string;
    expect(sent).toContain("It leaks!");
    expect(sent).toMatch(/A: Staff; holds 4 open; closed 2 Delivery Issue before; handled 2 earlier from this customer/);
    expect(sent).not.toMatch(/Maria|Liza|Rhea|Mara|SECRET|example\.com/);
  });

  it("explains why the person suits the Ticket with facts CREOMS counted", async () => {
    await history();
    const id = await ticket();
    const result = await suggestAssignee(deps(), mara, id, team, model(async () => ({ candidate: "A", why: "Knows these Tickets well." })), "op1");

    expect(result.ok && result.suggestion.why).toBe("Knows these Tickets well.");
    expect(result.ok && result.suggestion.facts).toEqual([
      "4 open Tickets now (team average 2.3)",
      "Closed 2 Delivery Issue Tickets before",
      "Handled 2 earlier Tickets from this Customer",
    ]);
  });

  it("changes nothing on the Ticket", async () => {
    const id = await ticket();
    await suggestAssignee(deps(), mara, id, team, model(async () => ({ candidate: "B", why: "Light load." })), "op1");

    const [t] = await db.sql`select claimed_by_id from tickets where id = ${id}`;
    expect(t.claimed_by_id).toBeNull();
  });

  it("falls back to the fixed rule when the model answers a letter not on the list, or fails", async () => {
    const id = await ticket();
    const result = await suggestAssignee(deps(), mara, id, team, model(async () => ({ candidate: "Z", why: "?" })), "op1");

    expect(result.ok && result.suggestion).toMatchObject({ suggestedId: "rhea", byRule: true, model: "rule" });
    expect(result.ok && result.suggestion.why).toMatch(/lightest load/);
    expect(result.ok && result.suggestion.facts[0]).toBe("1 open Ticket now (team average 2.3), the lightest load");
  });

  it("uses the rule when no model is set up", async () => {
    const id = await ticket();
    const result = await suggestAssignee(deps(), mara, id, team, [], "op1");

    expect(result.ok && result.suggestion).toMatchObject({ suggestedId: "rhea", byRule: true });
  });

  it("never suggests the current Claimer", async () => {
    const id = await ticket({ claimedBy: "rhea" });
    const result = await suggestAssignee(deps(), mara, id, team, [], "op1");

    expect(result.ok && result.suggestion.suggestedId).toBe("mara");
  });

  it("replays the same operation instead of asking again", async () => {
    const id = await ticket();
    const complete = vi.fn(async () => ({ candidate: "B", why: "Light load." }));
    await suggestAssignee(deps(), mara, id, team, model(complete), "op1");
    const again = await suggestAssignee(deps(), mara, id, team, model(complete), "op1");

    expect(complete).toHaveBeenCalledTimes(1);
    expect(again.ok && again.suggestion.suggestedId).toBe("rhea");
  });

  it("refuses a completed Ticket, an unknown one, and an empty team", async () => {
    const done = await ticket({ status: "completed" });
    expect(await suggestAssignee(deps(), mara, done, team, [], "op1")).toEqual({ ok: false, reason: "completed" });
    expect(await suggestAssignee(deps(), mara, 9999, team, [], "op2")).toEqual({ ok: false, reason: "not-found" });
    const id = await ticket();
    expect(await suggestAssignee(deps(), mara, id, [], [], "op3")).toEqual({ ok: false, reason: "no-candidates" });
  });

  it("records the Manager's decision once: accepted for the suggested person, changed for someone else", async () => {
    const id = await ticket();
    const made = await suggestAssignee(deps(), mara, id, team, [], "op1");
    if (!made.ok) throw new Error("no suggestion");

    expect(await recordAssigneeDecision(db.sql, made.suggestion.id, id, { id: "rhea", name: "Rhea Lim" }, "Mara Reyes")).toMatchObject({ kind: "accepted" });
    expect((await latestAssigneeSuggestion(db.sql, id))?.decision).toEqual({ kind: "accepted", appliedName: "Rhea Lim", by: "Mara Reyes" });

    const other = await ticket();
    const second = await suggestAssignee(deps(), mara, other, team, [], "op2");
    if (!second.ok) throw new Error("no suggestion");
    expect(await recordAssigneeDecision(db.sql, second.suggestion.id, other, { id: "liza", name: "Liza Cruz" }, "Mara Reyes")).toMatchObject({ kind: "changed" });
    expect(await recordAssigneeDecision(db.sql, second.suggestion.id, id, { id: "liza", name: "Liza Cruz" }, "Mara Reyes")).toBeNull();
  });
});
