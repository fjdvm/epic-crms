import { beforeEach, describe, expect, it, vi } from "vitest";

// Settings › Reports downloads (2026-12-08): access, dates and the Summary's Audit Event, at the route boundary.
const mocks = vi.hoisted(() => ({
  audit: vi.fn(async (_event: import("@/lib/audit-trail").AuditEvent) => {}),
  requireModule: vi.fn(), build: vi.fn(),
}));
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: mocks.audit }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: mocks.requireModule }));
vi.mock("@/features/reports/build", () => ({ buildReport: mocks.build }));

import { GET } from "@/app/api/reports/[report]/route";

const manager = { id: "portal-2", name: "Bea", role: "CREOMS Manager" };
const call = (report: string, query = "from=2026-12-01&to=2026-12-07") =>
  GET(new Request(`http://localhost/api/reports/${report}?${query}`), { params: Promise.resolve({ report }) } as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.useFakeTimers({ now: new Date("2026-12-08T04:00:00Z"), toFake: ["Date"] });
  mocks.requireModule.mockResolvedValue(manager);
  mocks.build.mockResolvedValue(Buffer.from("%PDF-"));
});

describe("a report download", () => {
  it("checks the report's own Module, then sends the PDF named after the report and the dates", async () => {
    const response = await call("orders");
    expect(mocks.requireModule).toHaveBeenCalledWith("Orders");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="orders-2026-12-01-to-2026-12-07.pdf"');
    expect(mocks.build.mock.calls[0][1]).toMatchObject({ from: "2026-12-01", to: "2026-12-07", days: 7 });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("joins Tickets and Conversations under Tickets, and Approvals under Management", async () => {
    await call("support");
    await call("approvals");
    expect(mocks.requireModule.mock.calls.map(([m]) => m)).toEqual(["Tickets", "Management"]);
  });

  it("is for Managers only: Staff are refused before anything is read", async () => {
    mocks.requireModule.mockResolvedValue({ ...manager, role: "Staff/Employee" });
    expect((await call("orders")).status).toBe(403);
    expect(mocks.build).not.toHaveBeenCalled();
  });

  it("refuses an unknown report and bad dates in plain words", async () => {
    expect((await call("payroll")).status).toBe(404);
    const bad = await call("orders", "from=2026-12-07&to=2026-12-01");
    expect(bad.status).toBe(400);
    expect(await bad.text()).toBe("From must be on or before To.");
    expect(mocks.build).not.toHaveBeenCalled();
  });

  it("says when a report could not be made", async () => {
    mocks.build.mockRejectedValue(new Error("down"));
    const response = await call("delivery");
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("The Delivery report could not be made.");
  });

  it("records the Summary report as a Dashboard export, success or failure, with the dates", async () => {
    await call("summary");
    mocks.build.mockRejectedValue(new Error("down"));
    await call("summary", "from=2026-11-01&to=2026-11-30");
    expect(mocks.audit.mock.calls.map(([e]) => e)).toMatchObject([
      { action: "dashboard.pdf_exported", outcome: "success", metadata: { choice: "2026-12-01..2026-12-07" } },
      { action: "dashboard.pdf_exported", outcome: "failure", metadata: { choice: "2026-11-01..2026-11-30", reason: "unavailable" } },
    ]);
  });
});
