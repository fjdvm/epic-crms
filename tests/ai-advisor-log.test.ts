import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ADVISOR_DAILY_CAP, questionsLeftToday, recordAsk } from "@/features/ai-insights/advisor/log";
import type { AuditEvent } from "@/lib/audit-trail";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;
let audited: AuditEvent[];
const audit = async (event: AuditEvent) => { audited.push(event); };
const rhea = { id: "s1", name: "Rhea" };
const entry = (question = "Best product?") => ({ question, tools: [{ name: "productDetail", input: { name: "Ube Jam" } }], answer: "Ube Jam.", model: "m" });

beforeAll(async () => {
  db = await startTestDatabase();
  await db.sql`create schema if not exists crms`;
  await db.sql.unsafe(readFileSync("docs/db/crms-ai-advisor.sql", "utf8"));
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
    await recordAsk(db.sql, audit, rhea, entry(), new Date("2026-11-30T15:59:00Z")); // 23:59 on 30 Nov
    await recordAsk(db.sql, audit, rhea, entry(), new Date("2026-11-30T16:00:00Z")); // midnight
    await recordAsk(db.sql, audit, rhea, entry(), new Date("2026-11-30T16:10:00Z"));
    await recordAsk(db.sql, audit, { id: "s2", name: "Ben" }, entry(), new Date("2026-11-30T16:10:00Z"));
    expect(await questionsLeftToday(db.sql, "s1", now)).toBe(38);
  });

  it("never goes below zero", async () => {
    const now = new Date("2026-11-30T04:00:00Z");
    for (let n = 0; n < ADVISOR_DAILY_CAP + 2; n++) await recordAsk(db.sql, audit, rhea, entry(), new Date(now.getTime() - n * 1000));
    expect(await questionsLeftToday(db.sql, "s1", now)).toBe(0);
  });
});

describe("recordAsk", () => {
  it("keeps the question, the look-ups and the answer with the person's name, and sends one audit event", async () => {
    const now = new Date("2026-11-30T04:00:00Z");
    await recordAsk(db.sql, audit, rhea, entry("Which customers stopped buying?"), now);
    const [row] = await db.sql`select * from crms.ai_advisor_messages`;
    expect(row).toMatchObject({ staff_id: "s1", staff_name: "Rhea", question: "Which customers stopped buying?", answer: "Ube Jam.", model: "m",
      tools: [{ name: "productDetail", input: { name: "Ube Jam" } }] });
    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({ module: "Dashboard", action: "ai_advisor.asked", outcome: "success",
      actor: { id: "s1", display_name: "Rhea" }, target: { type: "ai_advisor", display_name: "Which customers stopped buying?" },
      operationId: `ai-advisor:s1:${now.getTime()}`, metadata: { tools: ["productDetail"], model: "m" } });
  });
});
