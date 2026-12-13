import { beforeEach, describe, expect, it, vi } from "vitest";

const requireModule = vi.fn();
vi.mock("@/lib/portal/staff", () => ({ requireModule }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: vi.fn(() => { throw new Error("must not be reached"); }), ticketsWriterDatabase: vi.fn(() => { throw new Error("must not be reached"); }) }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: vi.fn(() => { throw new Error("must not be reached"); }) }));
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: vi.fn() }));
const recipients = vi.hoisted(() => vi.fn(async (): Promise<unknown[]> => { throw new Error("must not be reached"); }));
vi.mock("@/features/notifications/portal-gateway", () => ({ portalGateway: () => ({ recipients }) }));
vi.mock("@/features/notifications/staff-live", () => ({ nudgeStaff: vi.fn() }));
vi.mock("@/features/notifications/sync", () => ({ syncNotificationCopies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));

const { absentTickets, reassignAll, reassignOne, reassignOptions } = await import("@/features/tickets/reassign-actions");

describe("Reassign actions by URL or direct call", () => {
  beforeEach(() => requireModule.mockReset());

  for (const role of ["Staff", "Auditor"]) {
    it(`refuse a ${role} before touching any data`, async () => {
      requireModule.mockResolvedValue({ id: "u", name: "X", username: "x", role });

      expect(await reassignOne(1, "liza", "rhea", "why", "op")).toEqual({ ok: false, reason: "forbidden" });
      expect(await reassignAll([1], "liza", "rhea", "why", "op")).toEqual({ ok: false, reason: "forbidden" });
      expect(await reassignOptions()).toEqual({ ok: false, reason: "forbidden" });
      expect(await absentTickets("liza")).toEqual({ ok: false, reason: "forbidden" });
    });
  }
});

describe("who a Ticket can be moved to", () => {
  beforeEach(() => requireModule.mockReset());

  it("never moves a Ticket to an Admin, Super Admin, CEO or VP, even with the Tickets Module (Admin acts as a Manager but is never assigned)", async () => {
    requireModule.mockResolvedValue({ id: "m", name: "Mara", username: "mara", role: "CREOMS Manager" });
    recipients.mockResolvedValue(["Admin", "Super Admin", "CEO", "VP"].map((role, i) => ({ id: `p${i}`, username: `u${i}`, name: `Person ${i}`, role, modules: ["Tickets"] })));

    for (const toId of ["u0", "u1", "u2", "u3"]) {
      expect(await reassignOne(1, "liza", toId, "why", `op-${toId}`)).toEqual({ ok: false, reason: "invalid-recipient" });
    }
  });

  it("hands a Ticket down to Staff only: a CREOMS Manager or General Manager is never a target (owner's decision, 2026-12-13)", async () => {
    requireModule.mockResolvedValue({ id: "a", name: "Ada", username: "ada", role: "Admin" });
    recipients.mockResolvedValue(["CREOMS Manager", "General Manager"].map((role, i) => ({ id: `p${i}`, username: `m${i}`, name: `Manager ${i}`, role, modules: ["Tickets"] })));

    for (const toId of ["m0", "m1"]) {
      expect(await reassignOne(1, "ada", toId, "why", `op-${toId}`)).toEqual({ ok: false, reason: "invalid-recipient" });
      expect(await reassignAll([1], "liza", toId, "why", `op-all-${toId}`)).toEqual({ ok: false, reason: "invalid-recipient" });
    }
  });

  it("lets an Admin move Tickets as a Manager does", async () => {
    requireModule.mockResolvedValue({ id: "a", name: "Ada", username: "ada", role: "Admin" });
    recipients.mockResolvedValue([]);

    expect(await reassignOne(1, "liza", "rhea", "why", "op-admin")).toEqual({ ok: false, reason: "invalid-recipient" });
  });
});
