/** The Dashboard's periods are whole Philippine days: UTC+8, no daylight saving. */
const OFFSET_MS = 8 * 60 * 60 * 1000;

/** The periods every page with a period picker offers. */
export const PERIOD_PRESETS = ["today", "7-days", "this-month", "last-month", "90-days"] as const;

/** The Summary's periods: the same, plus All time. */
export const DASHBOARD_PRESETS = [...PERIOD_PRESETS, "all-time"] as const;

export type PeriodPreset = (typeof DASHBOARD_PRESETS)[number];

export const PERIOD_LABELS: Record<PeriodPreset, string> = {
  today: "Today",
  "7-days": "7 days",
  "this-month": "This month",
  "last-month": "Last month",
  "90-days": "90 days",
  "all-time": "All time",
};

/** All time starts before the shop's first Order; there is no period before it to compare with. */
export const ALL_TIME_START = new Date(0);

/** Whether a span is All time, whose previous period is empty. */
export const isAllTime = (span: Span): boolean => span.start.getTime() === ALL_TIME_START.getTime();

/** Half-open: includes `start`, excludes `end`. */
export interface Span {
  start: Date;
  end: Date;
}

export interface Period extends Span {
  /** The period of equal length that ends where this one starts. */
  previous: Span;
}

/** The moment a Philippine calendar date begins; months and days may overflow and roll over. */
function manilaMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day) - OFFSET_MS);
}

export function resolvePeriod(preset: PeriodPreset, now: Date): Period {
  const manila = new Date(now.getTime() + OFFSET_MS);
  const year = manila.getUTCFullYear();
  const month = manila.getUTCMonth();
  const day = manila.getUTCDate();
  const tomorrow = manilaMidnight(year, month, day + 1);

  let start: Date;
  let end = tomorrow;

  switch (preset) {
    case "today":
      start = manilaMidnight(year, month, day);
      break;
    case "7-days":
      start = manilaMidnight(year, month, day - 6);
      break;
    case "90-days":
      start = manilaMidnight(year, month, day - 89);
      break;
    case "this-month":
      start = manilaMidnight(year, month, 1);
      break;
    case "last-month":
      start = manilaMidnight(year, month - 1, 1);
      end = manilaMidnight(year, month, 1);
      break;
    case "all-time":
      return { start: ALL_TIME_START, end, previous: { start: ALL_TIME_START, end: ALL_TIME_START } };
  }

  const length = end.getTime() - start.getTime();

  return { start, end, previous: { start: new Date(start.getTime() - length), end: start } };
}


export interface SalesMonth extends Span {
  /** Philippine calendar month as `YYYY-MM`. */
  label: string;
  /** The current month, which has not finished. */
  soFar: boolean;
}

/** The six Philippine calendar months ending with the one `now` falls in, oldest first. */
export function lastSixMonths(now: Date): SalesMonth[] {
  const manila = new Date(now.getTime() + OFFSET_MS);
  const year = manila.getUTCFullYear();
  const month = manila.getUTCMonth();

  return [5, 4, 3, 2, 1, 0].map((back) => {
    const start = manilaMidnight(year, month - back, 1);
    const end = manilaMidnight(year, month - back + 1, 1);
    const label = new Date(start.getTime() + OFFSET_MS).toISOString().slice(0, 7);

    return { start, end, label, soFar: back === 0 };
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 366;

function manilaDate(text: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const start = manilaMidnight(year, month, day);
  const back = new Date(start.getTime() + OFFSET_MS);
  return back.getUTCFullYear() === year && back.getUTCMonth() === month && back.getUTCDate() === day ? start : null;
}

/**
 * Whole Philippine days from `from` to `to`, both included, as a half-open span. None when either date is not a real
 * `YYYY-MM-DD` date, `to` is before `from`, or the range is longer than 366 days. Days still to come simply hold no Orders.
 */
export function manilaDays(from: string, to: string): Span | null {
  const start = manilaDate(from);
  const last = manilaDate(to);
  if (!start || !last || last < start) return null;
  const end = new Date(last.getTime() + DAY_MS);
  if ((end.getTime() - start.getTime()) / DAY_MS > MAX_DAYS) return null;
  return { start, end };
}

/**
 * Pages pick their period as a From–To date range (owner's request, 2026-12-12): the key is "YYYY-MM-DD~YYYY-MM-DD",
 * whole Philippine days with both ends included. An old preset link (`?period=7-days`) still opens its dates.
 */
export type PeriodKey = string;

const KEY = /^(\d{4}-\d{2}-\d{2})~(\d{4}-\d{2}-\d{2})$/;

export const rangeKey = (from: string, to: string): PeriodKey => `${from}~${to}`;

/** The From and To dates in a key, or none when it is not shaped like one. */
export function splitPeriodKey(key: unknown): { from: string; to: string } | null {
  const match = typeof key === "string" ? KEY.exec(key) : null;
  return match ? { from: match[1], to: match[2] } : null;
}

/** The Philippine date an instant falls on, as YYYY-MM-DD. */
const manilaDay = (at: Date) => new Date(at.getTime() + OFFSET_MS).toISOString().slice(0, 10);

/** The last `days` whole days, today included. */
export function lastDaysKey(days: number, now: Date): PeriodKey {
  const to = manilaDay(now);
  return rangeKey(manilaDay(new Date(now.getTime() - (days - 1) * DAY_MS)), to);
}

function presetKey(value: string, now: Date): PeriodKey | null {
  if (value === "30-days") return lastDaysKey(30, now);
  const preset = PERIOD_PRESETS.find((p) => p === value);
  if (!preset) return null;
  const { start, end } = resolvePeriod(preset, now);
  return rangeKey(manilaDay(start), manilaDay(new Date(end.getTime() - 1)));
}

export interface RangePeriod extends Period {
  key: PeriodKey;
  from: string;
  to: string;
}

/** Why a From–To pick cannot be used, or none. Both dates included; To no later than today; at most 366 days. */
export function rangeProblem(from: string, to: string, now: Date): string | null {
  if (!manilaDate(from) || !manilaDate(to)) return "Pick a From and a To date.";
  if (from > to) return "From must be on or before To.";
  if (to > manilaDay(now)) return "To cannot be after today.";
  if (!manilaDays(from, to)) return `Pick a range of up to ${MAX_DAYS} days.`;
  return null;
}

function rangePeriod(key: PeriodKey, now: Date): RangePeriod | null {
  const dates = splitPeriodKey(key);
  if (!dates || rangeProblem(dates.from, dates.to, now)) return null;
  const { start, end } = manilaDays(dates.from, dates.to)!;
  const length = end.getTime() - start.getTime();
  return { key, ...dates, start, end, previous: { start: new Date(start.getTime() - length), end: start } };
}

/** The period in a page address: a valid range, an old preset's dates, or else the last `defaultDays` days. */
export function parsePeriodKey(raw: unknown, now: Date, defaultDays: number): RangePeriod {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value === "string") {
    const found = rangePeriod(value, now) ?? rangePeriod(presetKey(value, now) ?? "", now);
    if (found) return found;
  }
  return rangePeriod(lastDaysKey(defaultDays, now), now)!;
}

const LABEL_DAY = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });
const LABEL_FULL = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "Dec 6 – Dec 12, 2026", or one date when From and To are the same day. */
export function periodKeyLabel(key: PeriodKey): string {
  const dates = splitPeriodKey(key);
  if (!dates) return "";
  const from = new Date(`${dates.from}T00:00:00Z`);
  const to = new Date(`${dates.to}T00:00:00Z`);
  if (dates.from === dates.to) return LABEL_FULL.format(to);
  const sameYear = dates.from.slice(0, 4) === dates.to.slice(0, 4);
  return `${(sameYear ? LABEL_DAY : LABEL_FULL).format(from)} – ${LABEL_FULL.format(to)}`;
}
