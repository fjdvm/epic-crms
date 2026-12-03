import type postgres from "postgres";
import { z } from "zod";

import { recordAudit, staffAuditActor, type AuditTrail } from "@/lib/audit-trail";
import { DEFAULT_WEEK, isWeekHours, manilaParts, type WeekHours } from "@/lib/manila-time";
import { MANAGEMENT_MODULE } from "@/lib/portal/config";
import { canManage } from "@/lib/portal/roles";

import { fingerprint, minuteOf, withFailureAudit, type SettingSpec } from "./settings-audit";

/**
 * Working hours and holidays (#881): when the team is away, the AI answers Conversations. Business settings a Manager
 * keeps in Commerce Settings; the AI's own numbers stay fixed in code.
 */
type Staff = { id: string; name: string; role: string };
type Result = { ok: true } | { ok: false; reason: string };

export type Holiday = { day: string; name: string; source: "online" | "manual"; observed: boolean };

/** The week in force now. */
export async function loadWorkingHours(sql: postgres.Sql): Promise<WeekHours> {
  const [row] = await sql<{ week: unknown }[]>`
    select week from crms.working_hours_changes order by effective_from desc, id desc limit 1`;
  return row && isWeekHours(row.week) ? row.week : DEFAULT_WEEK;
}

/** Holidays from this year on, oldest first. */
export async function loadHolidays(sql: postgres.Sql, now = new Date()): Promise<Holiday[]> {
  const from = `${manilaParts(now).date.slice(0, 4)}-01-01`;
  const rows = await sql<{ day: string; name: string; source: "online" | "manual"; observed: boolean }[]>`
    select to_char(day, 'YYYY-MM-DD') as day, name, source, observed from crms.holidays where day >= ${from}::date order by day`;
  return rows.map((r) => ({ day: r.day, name: r.name, source: r.source, observed: r.observed }));
}

/** The observed holiday dates, for the away check. */
export async function observedHolidays(sql: postgres.Sql, now = new Date()): Promise<Set<string>> {
  return new Set((await loadHolidays(sql, now)).filter((h) => h.observed).map((h) => h.day));
}

const WORKING_HOURS_SPEC: SettingSpec = {
  module: MANAGEMENT_MODULE, action: "working_hours.changed", what: "change the Working hours",
  target: { type: "setting", id: "working-hours", display_name: "Working hours" },
};

/** A Manager saves the week. A new row each time, so it records who changed what; never optimistic. */
export function setWorkingHours(sql: postgres.Sql, audit: AuditTrail, staff: Staff, week: unknown): Promise<Result> {
  return withFailureAudit(audit, staff, WORKING_HOURS_SPEC, async () => {
    if (!canManage(staff)) return { ok: false, reason: "Only a Manager can change the Working hours." };
    if (!isWeekHours(week)) return { ok: false, reason: "Give each open day a start time before its end time." };
    const previous = await sql.begin(async (tx) => {
      const [last] = await tx<{ week: unknown }[]>`
        select week from crms.working_hours_changes order by effective_from desc, id desc limit 1 for update`;
      await tx`insert into crms.working_hours_changes (week, previous_week, changed_by_id, changed_by_name)
        values (${tx.json(week)}, ${last ? tx.json(last.week as postgres.JSONValue) : null}, ${staff.id}, ${staff.name})`;
      return last?.week ?? null;
    });
    await recordAudit(audit, {
      module: MANAGEMENT_MODULE, action: "working_hours.changed", outcome: "success", actor: staffAuditActor(staff),
      target: WORKING_HOURS_SPEC.target, description: `${staff.name} changed the Working hours.`,
      occurred_at: new Date().toISOString(), metadata: { previousWeek: previous, week },
      operationId: `working-hours:${staff.id}:${fingerprint(week)}:${minuteOf(new Date())}`,
    });
    return { ok: true };
  });
}

const HOLIDAYS_SPEC: SettingSpec = {
  module: MANAGEMENT_MODULE, action: "holidays.changed", what: "change the Holidays",
  target: { type: "setting", id: "holidays", display_name: "Holidays" },
};

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)));
const holidayChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add"), day, name: z.string().trim().min(1).max(120) }),
  z.object({ kind: z.literal("observe"), day, observed: z.boolean() }),
  z.object({ kind: z.literal("remove"), day }),
]);
export type HolidayChange = z.input<typeof holidayChange>;

/**
 * A Manager adds a holiday (the special non-working days proclaimed during the year), stops or resumes observing one,
 * or removes one they added. A fetched holiday cannot be removed, only not observed, so the next refresh leaves it so.
 */
export function changeHoliday(sql: postgres.Sql, audit: AuditTrail, staff: Staff, input: unknown): Promise<Result> {
  return withFailureAudit(audit, staff, HOLIDAYS_SPEC, async () => {
    if (!canManage(staff)) return { ok: false, reason: "Only a Manager can change the Holidays." };
    const parsed = holidayChange.safeParse(input);
    if (!parsed.success) return { ok: false, reason: "Enter a date and a name for the holiday." };
    const change = parsed.data;
    let description: string;
    if (change.kind === "add") {
      const added = await sql`insert into crms.holidays (day, name, source, observed, changed_by_name)
        values (${change.day}::date, ${change.name}, 'manual', true, ${staff.name}) on conflict (day) do nothing returning day`;
      if (added.length === 0) return { ok: false, reason: "That date is already a holiday." };
      description = `${staff.name} added the holiday ${change.name} on ${change.day}.`;
    } else if (change.kind === "observe") {
      const rows = await sql<{ name: string }[]>`update crms.holidays set observed = ${change.observed},
        changed_by_name = ${staff.name}, updated_at = now() where day = ${change.day}::date returning name`;
      if (rows.length === 0) return { ok: false, reason: "That holiday is no longer listed. Reload the page." };
      description = `${staff.name} ${change.observed ? "observes" : "no longer observes"} ${rows[0].name} on ${change.day}.`;
    } else {
      const rows = await sql<{ name: string }[]>`delete from crms.holidays
        where day = ${change.day}::date and source = 'manual' returning name`;
      if (rows.length === 0) return { ok: false, reason: "Only a holiday a Manager added can be removed; turn a fetched one off instead." };
      description = `${staff.name} removed the holiday ${rows[0].name} on ${change.day}.`;
    }
    await recordAudit(audit, {
      module: MANAGEMENT_MODULE, action: "holidays.changed", outcome: "success", actor: staffAuditActor(staff),
      target: HOLIDAYS_SPEC.target, description, occurred_at: new Date().toISOString(), metadata: { ...change },
      operationId: `holidays:${staff.id}:${fingerprint(change)}:${minuteOf(new Date())}`,
    });
    return { ok: true };
  });
}

/** Nager.Date: free, no key, and lists the Philippines' regular holidays. Proclaimed special days are added by a Manager. */
export const HOLIDAY_SOURCE = "https://date.nager.at/api/v3/PublicHolidays";

const fetched = z.array(z.object({ date: day, name: z.string().min(1), localName: z.string().optional() }));

/** The Philippines' holidays for a year from the online source; throws when it cannot be read. */
export async function fetchHolidays(year: number, fetcher: typeof fetch = fetch): Promise<{ day: string; name: string }[]> {
  const response = await fetcher(`${HOLIDAY_SOURCE}/${year}/PH`, { signal: AbortSignal.timeout(5_000), cache: "no-store" });
  if (!response.ok) throw new Error(`The holiday source answered ${response.status}`);
  const list = fetched.parse(await response.json());
  return list.map((h) => ({ day: h.date, name: h.name.slice(0, 120) }));
}

/**
 * Saves the fetched holidays for the given years. New dates are added and observed; a date already listed keeps its
 * name, source and whether it is observed, so a Manager's choice and manual holidays survive every refresh.
 */
export async function refreshHolidays(
  sql: postgres.Sql,
  years: number[],
  fetcher: typeof fetch = fetch,
): Promise<{ ok: true; added: number } | { ok: false; reason: string }> {
  let list: { day: string; name: string }[];
  try {
    list = (await Promise.all(years.map((year) => fetchHolidays(year, fetcher)))).flat();
  } catch (error) {
    console.error("Holidays could not be fetched", error);
    return { ok: false, reason: "The holiday list could not be fetched just now. The saved holidays still apply; try again later." };
  }
  if (list.length === 0) return { ok: true, added: 0 };
  const added = await sql`insert into crms.holidays (day, name, source)
    select d::date, n, 'online' from unnest(${list.map((h) => h.day)}::text[], ${list.map((h) => h.name)}::text[]) as t(d, n)
    on conflict (day) do nothing returning day`;
  return { ok: true, added: added.length };
}

/** This year and, from December, the next. */
export function holidayYears(now = new Date()): number[] {
  const { date } = manilaParts(now);
  const year = Number(date.slice(0, 4));
  return date.slice(5, 7) === "12" ? [year, year + 1] : [year];
}

/** Fetches the years that have no fetched holiday yet; quiet on failure, so opening a page never fails for it. */
export async function ensureHolidays(sql: postgres.Sql, now = new Date(), fetcher: typeof fetch = fetch): Promise<void> {
  const years = holidayYears(now);
  const rows = await sql<{ year: number }[]>`select distinct extract(year from day)::int as year from crms.holidays
    where source = 'online' and extract(year from day)::int = any(${years}::int[])`;
  const missing = years.filter((y) => !rows.some((r) => r.year === y));
  if (missing.length) await refreshHolidays(sql, missing, fetcher);
}

/** A Manager asks for the list again. Recorded with their name. */
export async function refreshHolidaysAsManager(
  sql: postgres.Sql, audit: AuditTrail, staff: Staff, now = new Date(), fetcher: typeof fetch = fetch,
): Promise<{ ok: true; added: number } | { ok: false; reason: string }> {
  const spec: SettingSpec = { ...HOLIDAYS_SPEC, action: "holidays.refreshed", what: "refresh the Holidays" };
  return withFailureAudit(audit, staff, spec, async () => {
    if (!canManage(staff)) return { ok: false, reason: "Only a Manager can refresh the Holidays." };
    const result = await refreshHolidays(sql, holidayYears(now), fetcher);
    if (result.ok) {
      await recordAudit(audit, {
        module: MANAGEMENT_MODULE, action: "holidays.refreshed", outcome: "success", actor: staffAuditActor(staff),
        target: HOLIDAYS_SPEC.target, description: `${staff.name} refreshed the Holidays (${result.added} new).`,
        occurred_at: now.toISOString(), metadata: { added: result.added },
        operationId: `holidays-refresh:${staff.id}:${minuteOf(now)}`,
      });
    }
    return result;
  });
}
