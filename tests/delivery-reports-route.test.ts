import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolvePeriod } from "@/features/dashboard/period";

const span = (p: { start: Date; end: Date }) => expect.objectContaining({ start: p.start, end: p.end });

const mocks = vi.hoisted(() => ({ requireModule: vi.fn(), report: vi.fn(), database: vi.fn(() => "reader") }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: mocks.requireModule }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: mocks.database }));
vi.mock("@/features/reports/fulfilment-report", async (original) => ({
  ...await original<typeof import("@/features/reports/fulfilment-report")>(),
  loadFulfilmentReport: mocks.report,
}));

import { GET } from "@/app/api/delivery/reports/route";

const now = new Date("2026-10-24T17:30:00Z");
const request = (period: string) => new Request(`http://localhost/api/delivery/reports?period=${period}`);
const figures = { placedToDispatched: null, dispatchedToDelivered: null, cancellationRate: null, returnRate: null, placed: 0, delivered: 0 };

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  mocks.requireModule.mockResolvedValue({ role: "CREOMS Manager" });
  mocks.report.mockResolvedValue({ ok: true, figures });
});
afterEach(() => vi.useRealTimers());

describe("Delivery reports for one period", () => {
  it("returns the chosen period's report, never cached by the browser", async () => {
    const response = await GET(request("last-month"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ ok: true, figures });
    expect(mocks.report).toHaveBeenCalledWith(mocks.database, { role: "CREOMS Manager", period: span(resolvePeriod("last-month", now)) });
  });

  it("falls back to 7 days for an unknown period", async () => {
    await GET(request("all-time"));
    expect(mocks.report).toHaveBeenCalledWith(mocks.database, expect.objectContaining({ period: span(resolvePeriod("7-days", now)) }));
  });

  it("refuses Staff without reading any Order", async () => {
    mocks.requireModule.mockResolvedValue({ role: "Staff" });
    const response = await GET(request("today"));
    expect(response.status).toBe(403);
    expect(mocks.report).not.toHaveBeenCalled();
  });

  it("checks Fulfilment access before anything else", async () => {
    mocks.requireModule.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(GET(request("today"))).rejects.toThrow("NEXT_REDIRECT");
    expect(mocks.report).not.toHaveBeenCalled();
  });
});
