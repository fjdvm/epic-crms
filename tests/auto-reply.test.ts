import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { closedReason, closingTime, DEFAULT_WEEK, describeOpening, isWeekHours, manilaParts, nextOpening } from "@/lib/manila-time";
import { autoReplyTrigger, NO_REPLY_MINUTES } from "@/features/tickets/auto-reply";
import { clearWake, wakeAt } from "@/features/tickets/auto-reply-wake";
import { runAutoReplies, type AutoReplyDeps } from "@/features/tickets/auto-reply-run";
import { changeHoliday, ensureHolidays, loadHolidays, loadWorkingHours, refreshHolidays, setWorkingHours } from "@/features/management/working-hours";
import { saveAutoReply, loadAutoReply } from "@/features/tickets/auto-reply-store";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

// Philippine time is UTC+8: 2026-12-07 is a Monday.
const at = (local: string) => new Date(`${local}+08:00`);
const minutes = (n: number) => n * 60_000;

describe("Philippine working hours", () => {
  it("reads the date, weekday and minute in Manila wherever the server runs", () => {
    expect(manilaParts(new Date("2026-12-06T16:30:00Z"))).toEqual({ date: "2026-12-07", weekday: 1, minutes: 30 });
  });

  it("is closed outside hours, on Sunday and all day on a holiday", () => {
    const none = new Set<string>();
    expect(closedReason(DEFAULT_WEEK, none, at("2026-12-07T10:00:00"))).toBeNull();
    expect(closedReason(DEFAULT_WEEK, none, at("2026-12-07T08:59:00"))).toBe("off_hours");
    expect(closedReason(DEFAULT_WEEK, none, at("2026-12-07T18:00:00"))).toBe("off_hours");
    expect(closedReason(DEFAULT_WEEK, none, at("2026-12-12T19:30:00"))).toBeNull(); // Saturday until 8 PM
    expect(closedReason(DEFAULT_WEEK, none, at("2026-12-13T10:00:00"))).toBe("off_hours"); // Sunday
    expect(closedReason(DEFAULT_WEEK, new Set(["2026-12-08"]), at("2026-12-08T10:00:00"))).toBe("holiday");
  });

  it("finds when the team is back, skipping Sunday and holidays", () => {
    const saturdayNight = at("2026-12-12T21:00:00");
    const opens = nextOpening(DEFAULT_WEEK, new Set(["2026-12-14"]), saturdayNight)!;
    expect(opens.toISOString()).toBe(at("2026-12-15T09:00:00").toISOString());
    expect(describeOpening(opens, saturdayNight)).toBe("Tuesday at 9:00 AM");
    expect(describeOpening(at("2026-12-08T09:00:00"), at("2026-12-07T20:00:00"))).toBe("tomorrow at 9:00 AM");
  });

  it("knows when today's working hours end, and has none while closed", () => {
    const none = new Set<string>();
    expect(closingTime(DEFAULT_WEEK, none, at("2026-12-07T10:00:00"))?.toISOString()).toBe(at("2026-12-07T18:00:00").toISOString());
    expect(closingTime(DEFAULT_WEEK, none, at("2026-12-12T10:00:00"))?.toISOString()).toBe(at("2026-12-12T20:00:00").toISOString());
    expect(closingTime(DEFAULT_WEEK, none, at("2026-12-07T19:00:00"))).toBeNull();
    expect(closingTime(DEFAULT_WEEK, new Set(["2026-12-08"]), at("2026-12-08T10:00:00"))).toBeNull();
  });

  it("refuses a week with a day that ends before it starts", () => {
    const bad = DEFAULT_WEEK.map((d, i) => (i === 1 ? { ...d, from: "18:00", to: "09:00" } : d));
    expect(isWeekHours(DEFAULT_WEEK)).toBe(true);
    expect(isWeekHours(bad)).toBe(false);
    expect(isWeekHours(DEFAULT_WEEK.slice(1))).toBe(false);
  });
});

describe("when the AI answers", () => {
  const now = at("2026-12-07T10:00:00");
  const message = (over = {}) => ({ ticketId: 1, customerMessageId: 2, sentAt: new Date(now.getTime() - minutes(1)), autoOn: false, ...over });
  const team = (over = {}) => ({ closed: null, now, ...over });

  it("leaves a fresh Message to Staff who are working", () => {
    expect(autoReplyTrigger(message(), team())).toBeNull();
  });
  it("answers when Auto is on, even during working hours", () => {
    expect(autoReplyTrigger(message({ autoOn: true }), team())).toBe("manual");
  });
  it("answers at once outside working hours and on holidays", () => {
    expect(autoReplyTrigger(message({ sentAt: now }), team({ closed: "off_hours" }))).toBe("off_hours");
    expect(autoReplyTrigger(message({ sentAt: now }), team({ closed: "holiday" }))).toBe("holiday");
  });
  it("waits 15 minutes for Staff during working hours, whether or not anyone is online", () => {
    expect(autoReplyTrigger(message({ sentAt: new Date(now.getTime() - minutes(NO_REPLY_MINUTES - 1)) }), team())).toBeNull();
    expect(autoReplyTrigger(message({ sentAt: new Date(now.getTime() - minutes(NO_REPLY_MINUTES)) }), team())).toBe("no_reply");
  });
  it("never answers a stale conversation", () => {
    expect(autoReplyTrigger(message({ autoOn: true, sentAt: new Date(now.getTime() - 73 * 3_600_000) }), team())).toBeNull();
  });
});

describe("the sweep, the Auto switch and the settings", () => {
  let db: TestDatabase;
  const manager = { id: "m1", name: "Mara Manager", role: "CREOMS Manager" };
  const staff = { id: "s1", name: "Sam Staff", role: "Staff" };
  const now = at("2026-12-07T20:00:00"); // Monday after hours

  beforeAll(async () => {
    db = await startTestDatabase();
    await db.sql.unsafe("create schema crms");
    await db.sql.unsafe(readFileSync("docs/db/crms-auto-reply.sql", "utf8"));
    await db.sql`insert into customers (id, full_name, first_name, email) values ('c1', 'Jane Cruz', 'Jane', 'j@example.com')`;
  }, 60_000);
  afterAll(async () => db?.close());
  beforeEach(async () => {
    await db.sql`truncate crms.auto_reply_requests, crms.ticket_auto_reply, crms.staff_activity, crms.holidays`;
    await db.sql`delete from tickets`;
  });

  async function ticketWith(messages: { sender: string; minutesAgo: number; internal?: boolean }[], status = "open") {
    const [t] = await db.sql<{ id: number }[]>`insert into tickets (customer_id, subject, status) values ('c1', 'Help', ${status}) returning id`;
    let last = 0;
    for (const m of messages) {
      const [row] = await db.sql<{ id: number }[]>`insert into ticket_messages (ticket_id, sender, body, internal, created_at)
        values (${t.id}, ${m.sender}, 'hi', ${m.internal ?? false}, ${new Date(now.getTime() - minutes(m.minutesAgo))}) returning id`;
      last = row.id;
    }
    return { ticketId: t.id, lastMessageId: last };
  }

  function deps(ask: AutoReplyDeps["ask"], when = now): AutoReplyDeps & { events: unknown[] } {
    const events: unknown[] = [];
    return {
      crms: db.sql, storefront: db.sql, week: async () => DEFAULT_WEEK, holidays: async () => new Set(), ask,
      audit: async (e) => { events.push(e); }, now: when, events,
    };
  }

  it("asks the storefront once for each waiting Customer Message, after hours, with when the team is back", async () => {
    const waiting = await ticketWith([{ sender: "customer", minutesAgo: 2 }]);
    await ticketWith([{ sender: "customer", minutesAgo: 5 }, { sender: "staff", minutesAgo: 1 }]); // answered
    await ticketWith([{ sender: "customer", minutesAgo: 2 }], "on_hold");
    const ask = vi.fn(async () => ({ replied: true as const, messageId: 99, outcome: "answered" }));
    const d = deps(ask);
    expect(await runAutoReplies(d)).toEqual({ asked: 1, replied: 1 });
    expect(ask).toHaveBeenCalledWith({ ticketId: waiting.ticketId, customerMessageId: waiting.lastMessageId, trigger: "off_hours", teamBackAt: "tomorrow at 9:00 AM" });
    expect(d.events).toMatchObject([{ action: "ticket.ai_auto_replied", actor: { type: "process", display_name: "AI assistant" } }]);
    // A second sweep never asks again.
    expect(await runAutoReplies(deps(ask))).toEqual({ asked: 0, replied: 0 });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("treats an Internal note as no reply", async () => {
    await ticketWith([{ sender: "customer", minutesAgo: 3 }, { sender: "staff", minutesAgo: 1, internal: true }]);
    const ask = vi.fn(async () => ({ replied: false as const, skipped: "already_answered" }));
    expect((await runAutoReplies(deps(ask))).asked).toBe(1);
  });

  it("leaves a fresh Message to the team during working hours, says when it is due, and asks again after a failure", async () => {
    const working = at("2026-12-07T10:00:00");
    await ticketWith([{ sender: "customer", minutesAgo: 600 + 2 }]); // sent 9:58 AM, relative to the 8 PM `now`
    const ask = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue({ replied: true, messageId: 5, outcome: "answered" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Nobody is online, but it is working hours: the Message waits 15 minutes.
    expect(await runAutoReplies(deps(ask, working))).toEqual({ asked: 0, replied: 0, nextDueAt: at("2026-12-07T10:13:00") });
    // 20 minutes later: no Staff reply yet.
    const later = new Date(working.getTime() + minutes(20));
    expect(await runAutoReplies(deps(ask, later))).toEqual({ asked: 1, replied: 0 }); // the storefront was down
    expect(await runAutoReplies(deps(ask, later))).toEqual({ asked: 1, replied: 1 });
    expect(ask.mock.calls.at(-1)?.[0]).toMatchObject({ trigger: "no_reply", teamBackAt: undefined });
  });

  it("is due at closing time when the working hours end before the 15 minutes", async () => {
    await ticketWith([{ sender: "customer", minutesAgo: 5 + 120 }]); // sent 5:55 PM, relative to the 8 PM `now`
    const ask = vi.fn(async () => ({ replied: true as const, messageId: 5, outcome: "answered" }));
    expect(await runAutoReplies(deps(ask, at("2026-12-07T17:58:00")))).toEqual({ asked: 0, replied: 0, nextDueAt: at("2026-12-07T18:00:00") });
    expect(await runAutoReplies(deps(ask, at("2026-12-07T18:00:05")))).toEqual({ asked: 1, replied: 1 });
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ trigger: "off_hours", teamBackAt: "tomorrow at 9:00 AM" }));
  });

  it("answers during working hours once Staff switch Auto on", async () => {
    const working = at("2026-12-07T10:00:00");
    const { ticketId } = await ticketWith([{ sender: "customer", minutesAgo: 600 }]);
    const ask = vi.fn(async () => ({ replied: true as const, messageId: 5, outcome: "answered" }));
    expect((await runAutoReplies(deps(ask, working))).asked).toBe(0);
    expect(await saveAutoReply(db.sql, ticketId, true, staff)).toBe(true);
    expect(await saveAutoReply(db.sql, ticketId, true, staff)).toBe(false); // no change, nothing to log
    expect(await loadAutoReply(db.sql, ticketId)).toEqual({ enabled: true, changedByName: "Sam Staff" });
    expect(await runAutoReplies(deps(ask, working))).toEqual({ asked: 1, replied: 1 });
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ trigger: "manual" }));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("lets only a Manager change the Working hours, and keeps the default until then", async () => {
    const audit = vi.fn(async () => {});
    expect(await loadWorkingHours(db.sql)).toEqual(DEFAULT_WEEK);
    const week = DEFAULT_WEEK.map((d, i) => (i === 0 ? { ...d, open: true } : d));
    expect(await setWorkingHours(db.sql, audit, staff, week)).toMatchObject({ ok: false });
    expect(await setWorkingHours(db.sql, audit, manager, week.slice(1))).toMatchObject({ ok: false });
    expect(await setWorkingHours(db.sql, audit, manager, week)).toEqual({ ok: true });
    expect(await loadWorkingHours(db.sql)).toEqual(week);
    expect(audit).toHaveBeenLastCalledWith(expect.objectContaining({ action: "working_hours.changed", outcome: "success" }));
  });

  it("fetches holidays online, keeps a Manager's choices on refresh, and keeps the list when the source is down", async () => {
    const list = [{ date: "2026-12-25", name: "Christmas Day", localName: "Araw ng Pasko" }, { date: "2026-12-30", name: "Rizal Day" }];
    const fetcher = vi.fn(async () => new Response(JSON.stringify(list), { status: 200 })) as unknown as typeof fetch;
    const audit = vi.fn(async () => {});
    expect(await refreshHolidays(db.sql, [2026], fetcher)).toEqual({ ok: true, added: 2 });
    expect(vi.mocked(fetcher).mock.calls[0][0]).toBe("https://date.nager.at/api/v3/PublicHolidays/2026/PH");
    expect(await changeHoliday(db.sql, audit, manager, { kind: "observe", day: "2026-12-30", observed: false })).toEqual({ ok: true });
    expect(await changeHoliday(db.sql, audit, manager, { kind: "add", day: "2026-12-24", name: "Christmas Eve (special)" })).toEqual({ ok: true });
    expect(await changeHoliday(db.sql, audit, staff, { kind: "add", day: "2026-12-31", name: "New Year's Eve" })).toMatchObject({ ok: false });
    expect(await changeHoliday(db.sql, audit, manager, { kind: "remove", day: "2026-12-25" })).toMatchObject({ ok: false });
    expect(await refreshHolidays(db.sql, [2026], fetcher)).toEqual({ ok: true, added: 0 });
    const down = vi.fn(async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await refreshHolidays(db.sql, [2026], down)).toMatchObject({ ok: false });
    expect(await loadHolidays(db.sql, now)).toEqual([
      { day: "2026-12-24", name: "Christmas Eve (special)", source: "manual", observed: true },
      { day: "2026-12-25", name: "Christmas Day", source: "online", observed: true },
      { day: "2026-12-30", name: "Rizal Day", source: "online", observed: false },
    ]);
  });

  it("fetches a missing year only once, this year and next from December", async () => {
    const fetcher = vi.fn(async (url: string) => new Response(JSON.stringify([{ date: `${url.split("/").at(-2)}-01-01`, name: "New Year's Day" }]))) as unknown as typeof fetch;
    await ensureHolidays(db.sql, now, fetcher);
    await ensureHolidays(db.sql, now, fetcher);
    expect(vi.mocked(fetcher).mock.calls.map((c) => c[0])).toEqual([
      "https://date.nager.at/api/v3/PublicHolidays/2026/PH", "https://date.nager.at/api/v3/PublicHolidays/2027/PH",
    ]);
  });
});

describe("the one-shot wake-up", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { clearWake(); vi.useRealTimers(); });

  it("sweeps once, a little after the earliest due time", () => {
    const sweep = vi.fn();
    const now = Date.now();
    wakeAt(new Date(now + minutes(10)), sweep, now);
    wakeAt(new Date(now + minutes(12)), sweep, now); // later: the earlier wake-up covers it
    wakeAt(undefined, sweep, now);
    vi.advanceTimersByTime(minutes(10));
    expect(sweep).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5_000);
    expect(sweep).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(minutes(30));
    expect(sweep).toHaveBeenCalledTimes(1);
  });

  it("moves to an earlier due time", () => {
    const sweep = vi.fn();
    const now = Date.now();
    wakeAt(new Date(now + minutes(10)), sweep, now);
    wakeAt(new Date(now + minutes(2)), sweep, now);
    vi.advanceTimersByTime(minutes(2) + 5_000);
    expect(sweep).toHaveBeenCalledTimes(1);
  });
});
