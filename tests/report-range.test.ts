import { describe, expect, it } from "vitest";

import { manilaToday, MAX_REPORT_DAYS, parseReportRange, shiftDate } from "@/features/reports/range";

const now = new Date("2026-12-08T17:30:00Z"); // December 9, 01:30 in Philippine time.

describe("Settings › Reports date range", () => {
  it("takes both dates whole, in Philippine time, with the same span before it to compare", () => {
    expect(manilaToday(now)).toBe("2026-12-09");
    const parsed = parseReportRange("2026-12-01", "2026-12-07", now);
    expect(parsed).toMatchObject({ ok: true, range: { from: "2026-12-01", to: "2026-12-07", days: 7,
      start: new Date("2026-11-30T16:00:00Z"), end: new Date("2026-12-07T16:00:00Z"),
      previous: { start: new Date("2026-11-23T16:00:00Z"), end: new Date("2026-11-30T16:00:00Z") } } });
    expect(parseReportRange("2026-12-09", "2026-12-09", now)).toMatchObject({ ok: true, range: { days: 1 } });
  });

  it("refuses missing or impossible dates, From after To, a To after today, and over a year", () => {
    expect(parseReportRange(null, "2026-12-01", now)).toEqual({ ok: false, reason: "Pick a From and a To date." });
    expect(parseReportRange("2026-02-30", "2026-03-01", now)).toEqual({ ok: false, reason: "Pick a From and a To date." });
    expect(parseReportRange("2026-12-05", "2026-12-01", now)).toEqual({ ok: false, reason: "From must be on or before To." });
    expect(parseReportRange("2026-12-01", "2026-12-10", now)).toEqual({ ok: false, reason: "To cannot be after today." });
    expect(parseReportRange(shiftDate("2026-12-09", -MAX_REPORT_DAYS), "2026-12-09", now)).toMatchObject({ ok: false, reason: expect.stringContaining("366 days") });
    expect(parseReportRange(shiftDate("2026-12-09", -(MAX_REPORT_DAYS - 1)), "2026-12-09", now)).toMatchObject({ ok: true });
  });
});
