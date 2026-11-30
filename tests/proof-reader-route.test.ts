import { beforeEach, describe, expect, it, vi } from "vitest";

const reportLiveError = vi.hoisted(() => vi.fn(async () => {}));
const readPendingRefundProofs = vi.hoisted(() => vi.fn());
vi.mock("@/features/returns/refund-proof-reader", () => ({ readPendingRefundProofs }));
vi.mock("@/lib/ai/structured", () => ({ configuredVisionModels: () => [] }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => ({}) }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: () => ({}) }));
vi.mock("@/lib/error-monitor", () => ({ reportLiveError }));
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: vi.fn() }));
vi.mock("@/features/returns/photo-bytes", () => ({ fetchReturnPhoto: vi.fn() }));

const { GET } = await import("@/app/api/cron/proof-reader/route");
const call = (query = "", authorization?: string) =>
  GET(Object.assign(new Request(`http://localhost/api/cron/proof-reader${query}`, { headers: authorization ? { authorization } : {} }),
    { nextUrl: new URL(`http://localhost/api/cron/proof-reader${query}`) }) as never);

beforeEach(() => { vi.clearAllMocks(); process.env.CRON_SECRET = "cron-secret"; });

describe("the Proof reader route", () => {
  it("rejects callers without the cron credential and reads nothing", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("", "Bearer wrong")).status).toBe(401);
    expect(readPendingRefundProofs).not.toHaveBeenCalled();
  });
  it("sweeps refund proofs, or reads only the one Return named; payment proofs are retired, so ?proof= reads nothing extra", async () => {
    readPendingRefundProofs.mockResolvedValue({ read: 1, needsReview: 0, skipped: 0 });
    const response = await call("", "Bearer cron-secret");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ refunds: { read: 1, needsReview: 0, skipped: 0 } });
    expect(readPendingRefundProofs.mock.calls[0][1]).toBeUndefined();
    await call("?refund=4", "Bearer cron-secret");
    expect(readPendingRefundProofs.mock.calls[1][1]).toBe(4);
  });
  it("reports a failed run without leaking details", async () => {
    readPendingRefundProofs.mockRejectedValue(new Error("secret detail"));
    const response = await call("", "Bearer cron-secret");
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "proof reader failed" });
    expect(reportLiveError).toHaveBeenCalled();
  });
});
