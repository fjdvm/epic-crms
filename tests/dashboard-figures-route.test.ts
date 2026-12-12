import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolvePeriod } from "@/features/dashboard/period";

const span = (p: { start: Date; end: Date }) => expect.objectContaining({ start: p.start, end: p.end });

const mocks = vi.hoisted(() => ({
  requireModule: vi.fn(), heldModules: vi.fn(), analytics: vi.fn(), attention: vi.fn(),
  database: vi.fn(() => "reader"),
}));
vi.mock("@/lib/portal/staff", () => ({ requireModule: mocks.requireModule, heldModules: mocks.heldModules }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: mocks.database }));
vi.mock("@/features/dashboard/attention", async (original) => ({
  ...await original<typeof import("@/features/dashboard/attention")>(),
  loadAttention: mocks.attention,
}));
vi.mock("@/features/dashboard/figures", async (original) => ({
  ...await original<typeof import("@/features/dashboard/figures")>(),
  loadCachedAnalytics: mocks.analytics,
}));

import { GET } from "@/app/api/dashboard/figures/route";

const now = new Date("2026-10-24T17:30:00Z");
const request = (period: string) => new Request(`http://localhost/api/dashboard/figures?period=${period}`);
const sales = { ok: true, current: 123456, previous: 100000 };

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  mocks.heldModules.mockResolvedValue(["Orders"]);
  mocks.analytics.mockResolvedValue({
    sales: Promise.resolve(sales),
    // Period-independent widgets never leave the server on a period switch, and are not awaited.
    monthlySales: new Promise(() => {}),
    customersByStage: new Promise(() => {}),
  });
});
afterEach(() => vi.useRealTimers());

describe("Dashboard period figures", () => {
  it("returns only the period widgets for the chosen period, never cached by the browser", async () => {
    const response = await GET(request("last-month"));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ sales });
    expect(mocks.analytics).toHaveBeenCalledWith(mocks.database, {
      period: span(resolvePeriod("last-month", now)), modules: ["Orders"], now,
    });
    expect(mocks.attention).not.toHaveBeenCalled();
  });

  it("reads a From–To range, and opens an old preset link on its dates", async () => {
    await GET(request("2026-10-01~2026-10-03"));
    expect(mocks.analytics).toHaveBeenCalledWith(mocks.database, expect.objectContaining({
      period: expect.objectContaining({ key: "2026-10-01~2026-10-03", start: new Date("2026-09-30T16:00:00Z"), end: new Date("2026-10-03T16:00:00Z") }),
    }));
  });

  it("falls back to 7 days for an unknown period", async () => {
    await GET(request("forever"));
    expect(mocks.analytics).toHaveBeenCalledWith(mocks.database, expect.objectContaining({
      period: span(resolvePeriod("7-days", now)),
    }));
  });

  it("checks Dashboard access before loading any figure", async () => {
    mocks.requireModule.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(GET(request("today"))).rejects.toThrow("NEXT_REDIRECT");
    expect(mocks.heldModules).not.toHaveBeenCalled();
    expect(mocks.analytics).not.toHaveBeenCalled();
  });
});
