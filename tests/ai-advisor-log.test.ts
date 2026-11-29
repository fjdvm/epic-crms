import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ADVISOR_DAILY_CAP, finishAsk, questionsLeftToday, releaseAsk, reserveAsk } from "@/features/ai-insights/advisor/log";
import type { AuditEvent } from "@/lib/audit-trail";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;
let audited: AuditEvent[];
const audit = async (event: AuditEvent) => { audited.push(event); };
const rhea = { id: "s1", name: "Rhea" };
const answer = { tools: [{ name: "productDetail", input: { name: "Ube Jam" } }], answer: "Ube Jam.", model: "m" };
const asked = async (staff: { id: string; name: string }, at: Date, question = "Best product?") => {
  const r = await reserveAsk(db.sql, staff, question, at);
  if (!r) throw new Error("refused");
  await finishAsk(db.sql, audit, staff, r, answer, at);
  return r;
};

beforeAll(async () => {
  db = await startTestDatabase();
  await db.sql`create schema if not exists crms`;
  await db.sql.unsafe(readFileSync("docs/db/crms-ai-advisor.sql", "utf8"));
  await db.sql.unsafe(readFileSync("docs/db/crms-ai-advisor-reserve.sql", "utf8"));
}, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  audited = [];
  await db.sql`truncate crms.ai_advisor_messages restart identity`;
});

describe("the Advisor's daily cap", () => {
  it("is 40 questions a person a day", () => {
    expect(ADVISOR_DAILY_CAP).toBe(40);
  });

  it("counts only this person's questions since Manila midnight", async () => {
    const now = new Date("2026-11-30T16:30:00Z"); // 00:30 on 1 Dec in Manila
    await asked(rhea, new Date("2026-11-30T15:59:00Z")); // 23:59 on 30 Nov
    await asked(rhea, new Date("2026-11-30T16:00:00Z")); // midnight
    await asked(rhea, new Date("2026-11-30T16:10:00Z"));
    await asked({ id: "s2", name: "Ben" }, new Date("2026-11-30T16:10:00Z"));
    expect(await questionsLeftToday(db.sql, "s1", now)).toBe(38);
  });

  it("refuses a reservation once the day's questions are used, and never goes below zero", async () => {
    const now = new Date("2026-11-30T04:00:00Z");
    for (let n = 0; n < ADVISOR_DAILY_CAP; n++) await asked(rhea, now);
    expect(await reserveAsk(db.sql, rhea, "One more?", now)).toBeNull();
    expect(await questionsLeftToday(db.sql, "s1", now)).toBe(0);
  });

  it("holds under parallel requests: never more than the cap", async () => {
    const now = new Date("2026-11-30T04:00:00Z");
    for (let n = 0; n < ADVISOR_DAILY_CAP - 2; n++) await asked(rhea, now);
    const results = await Promise.all(Array.from({ length: 6 }, () => reserveAsk(db.sql, rhea, "Race?", now)));
    expect(results.filter(Boolean)).toHaveLength(2);
    expect(await questionsLeftToday(db.sql, "s1", now)).toBe(0);
  });

  it("counts a question while it is being answered, and gives it back when released", async () => {
    const now = new Date("2026-11-30T04:00:00Z");
    const r = (await reserveAsk(db.sql, rhea, "Pending?", now))!;
    expect(r.left).toBe(39);
    expect(await questionsLeftToday(db.sql, "s1", now)).toBe(39);
    await releaseAsk(db.sql, r);
    expect(await questionsLeftToday(db.sql, "s1", now)).toBe(40);
  });
});

describe("finishAsk", () => {
  it("keeps the question, the look-ups and the answer with the person's name, and sends one audit event", async () => {
    const now = new Date("2026-11-30T04:00:00Z");
    const r = await asked(rhea, now, "Which customers stopped buying?");
    const [row] = await db.sql`select * from crms.ai_advisor_messages`;
    expect(row).toMatchObject({ staff_id: "s1", staff_name: "Rhea", question: "Which customers stopped buying?", answer: "Ube Jam.", model: "m",
      status: "answered", tools: [{ name: "productDetail", input: { name: "Ube Jam" } }] });
    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({ module: "Dashboard", action: "ai_advisor.asked", outcome: "success",
      actor: { id: "s1", display_name: "Rhea" }, target: { type: "ai_advisor", display_name: "Which customers stopped buying?" },
      operationId: r.operationId, metadata: { tools: ["productDetail"], model: "m" } });
  });

  it("gives every question its own operation, even in the same millisecond", async () => {
    const now = new Date("2026-11-30T04:00:00Z");
    const [a, b] = await Promise.all([asked(rhea, now), asked(rhea, now)]);
    expect(a.operationId).not.toBe(b.operationId);
    const [{ count }] = await db.sql`select count(*)::int as count from crms.ai_advisor_messages where status = 'answered'`;
    expect(count).toBe(2);
  });

  it("does not release an answered question", async () => {
    const now = new Date("2026-11-30T04:00:00Z");
    const r = await asked(rhea, now);
    await releaseAsk(db.sql, r);
    expect(await questionsLeftToday(db.sql, "s1", now)).toBe(39);
  });
});
