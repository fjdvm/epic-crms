import type { Period } from "@/features/dashboard/period";

/** Reports use whole Philippine days: UTC+8, no daylight saving. */
const OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The longest range one report covers, so a download stays quick. */
export const MAX_REPORT_DAYS = 366;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date in the Philippines, as YYYY-MM-DD. */
export function manilaToday(now: Date): string {
  return new Date(now.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** The date `days` before `date` (YYYY-MM-DD). */
export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The moment a Philippine date (YYYY-MM-DD) begins. */
const manilaStart = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - OFFSET_MS);

export type ReportRange = Period & { from: string; to: string; days: number };

/**
 * The From and To dates a person picked, both included, as a half-open span in Philippine time, with the span of the
 * same length just before it for comparisons. Refuses a bad date, From after To, a To after today, or over a year.
 */
export function parseReportRange(from: unknown, to: unknown, now: Date): { ok: true; range: ReportRange } | { ok: false; reason: string } {
  if (typeof from !== "string" || typeof to !== "string" || !DATE.test(from) || !DATE.test(to) ||
    !Number.isFinite(Date.parse(`${from}T00:00:00Z`)) || !Number.isFinite(Date.parse(`${to}T00:00:00Z`)) ||
    new Date(`${from}T00:00:00Z`).toISOString().slice(0, 10) !== from || new Date(`${to}T00:00:00Z`).toISOString().slice(0, 10) !== to) {
    return { ok: false, reason: "Pick a From and a To date." };
  }
  if (from > to) return { ok: false, reason: "From must be on or before To." };
  if (to > manilaToday(now)) return { ok: false, reason: "To cannot be after today." };
  const start = manilaStart(from);
  const end = manilaStart(shiftDate(to, 1));
  const days = Math.round((end.getTime() - start.getTime()) / DAY_MS);
  if (days > MAX_REPORT_DAYS) return { ok: false, reason: `Pick a range of up to ${MAX_REPORT_DAYS} days.` };
  return { ok: true, range: { from, to, days, start, end, previous: { start: new Date(start.getTime() - days * DAY_MS), end: start } } };
}
