/**
 * The shop's clock: Philippine time (Asia/Manila, UTC+8, no daylight saving). Working hours and holidays are read
 * against it, wherever the server runs.
 */
const OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** One weekday's hours, as "HH:MM" in Philippine time. `to` is after `from`; a closed day ignores both. */
export type DayHours = { open: boolean; from: string; to: string };
/** Sunday first, as `Date.getUTCDay()` counts. */
export type WeekHours = [DayHours, DayHours, DayHours, DayHours, DayHours, DayHours, DayHours];

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** The storefront's posted hours: Monday to Thursday 9 to 6, Friday and Saturday 9 to 8, closed on Sunday. */
export const DEFAULT_WEEK: WeekHours = [
  { open: false, from: "09:00", to: "18:00" },
  { open: true, from: "09:00", to: "18:00" },
  { open: true, from: "09:00", to: "18:00" },
  { open: true, from: "09:00", to: "18:00" },
  { open: true, from: "09:00", to: "18:00" },
  { open: true, from: "09:00", to: "20:00" },
  { open: true, from: "09:00", to: "20:00" },
];

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function minutesOf(time: string): number | null {
  const match = TIME.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** A valid week: seven days, each open day with a start before its end. */
export function isWeekHours(value: unknown): value is WeekHours {
  if (!Array.isArray(value) || value.length !== 7) return false;
  return value.every((day) => {
    if (!day || typeof day !== "object" || typeof day.open !== "boolean") return false;
    const from = minutesOf(day.from), to = minutesOf(day.to);
    return from !== null && to !== null && (!day.open || from < to);
  });
}

/** The Philippine date ("YYYY-MM-DD"), weekday and minute of the day at `now`. */
export function manilaParts(now: Date): { date: string; weekday: number; minutes: number } {
  const local = new Date(now.getTime() + OFFSET_MS);
  return {
    date: local.toISOString().slice(0, 10),
    weekday: local.getUTCDay(),
    minutes: local.getUTCHours() * 60 + local.getUTCMinutes(),
  };
}

/** The instant a Philippine date and minute of the day starts. */
function instantOf(date: string, minutes: number): Date {
  return new Date(Date.parse(`${date}T00:00:00Z`) - OFFSET_MS + minutes * 60_000);
}

export type Closed = "off_hours" | "holiday";

/** Why the shop is closed at `now`, or null while it is working. A holiday closes the whole day. */
export function closedReason(week: WeekHours, holidays: ReadonlySet<string>, now: Date): Closed | null {
  const { date, weekday, minutes } = manilaParts(now);
  if (holidays.has(date)) return "holiday";
  const day = week[weekday];
  if (!day.open) return "off_hours";
  return minutes >= minutesOf(day.from)! && minutes < minutesOf(day.to)! ? null : "off_hours";
}

/** When today's working hours end, while the team is working at `now`; null while the shop is closed. */
export function closingTime(week: WeekHours, holidays: ReadonlySet<string>, now: Date): Date | null {
  if (closedReason(week, holidays, now) !== null) return null;
  const { date, weekday } = manilaParts(now);
  return instantOf(date, minutesOf(week[weekday].to)!);
}

/** When the team is next working, within two weeks; null when no day is open. */
export function nextOpening(week: WeekHours, holidays: ReadonlySet<string>, now: Date): Date | null {
  if (closedReason(week, holidays, now) === null) return now;
  for (let i = 0; i <= 14; i++) {
    const { date, weekday } = manilaParts(new Date(now.getTime() + i * DAY_MS));
    const day = week[weekday];
    if (!day.open || holidays.has(date)) continue;
    const opens = instantOf(date, minutesOf(day.from)!);
    if (opens > now) return opens;
  }
  return null;
}

const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });

/** "today at 9:00 AM", "tomorrow at 9:00 AM" or "Monday at 9:00 AM", for the Customer. */
export function describeOpening(opens: Date, now: Date): string {
  const days = Math.round((Date.parse(manilaParts(opens).date) - Date.parse(manilaParts(now).date)) / DAY_MS);
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : WEEKDAYS[manilaParts(opens).weekday];
  return `${day} at ${clock.format(opens)}`;
}

/**
 * A date (`YYYY-MM-DD`) or `datetime-local` value never earlier than `min`, for boxes that take only the future.
 * `min` disables past days in the browser's calendar, but the time columns and typed digits still reach a past
 * moment, so every change goes through this: a past pick snaps to `min`.
 */
export function notBefore(value: string, min: string): string {
  return value && value < min ? min : value;
}
