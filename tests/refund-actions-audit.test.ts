import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AuditEvent } from "@/lib/audit-trail";

const durable = vi.hoisted(() => vi.fn(async (_event: AuditEvent) => {}));
const bestEffort = vi.hoisted(() => vi.fn(async (_event: AuditEvent) => {}));
const staff = vi.hoisted(() => ({ current: { id: "u-mia", name: "Mia", username: "mia", email: "", role: "CRMS Manager" } }));
const storefront = vi.hoisted(() => ({
  retryStorefrontRefund: vi.fn(), checkStorefrontRefund: vi.fn(), recordStorefrontManualRefund: vi.fn(), restartOrderRefund: vi.fn(), payStorefrontRefundToAccount: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/durable-audit", () => ({ recordDurably: durable }));
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: bestEffort }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: vi.fn(async () => staff.current) }));
vi.mock("@/lib/storefront", () => storefront);
vi.mock("@/features/files/server", () => ({ recordUpload: vi.fn(async () => ({ fileId: "file-1" })) }));

const { checkRefundWithXendit, markRefunded, payRefundToAccount, restartCancelledOrderRefund, retryRefund } = await import("@/features/orders/refund-actions");

const refund = { status: "succeeded", orderId: 42, amountInCentavos: 15000 };

beforeEach(() => {
  vi.clearAllMocks();
  staff.current = { ...staff.current, role: "CRMS Manager" };
  for (const fn of Object.values(storefront)) fn.mockResolvedValue({ ok: true, refund });
});

describe("refund actions are audited (#841)", () => {
  it("saves a Manager's refund step as a pending audit record under their name", async () => {
    await retryRefund("ref_abc");
    expect(bestEffort).not.toHaveBeenCalled();
    expect(durable).toHaveBeenCalledTimes(1);
    expect(durable.mock.calls[0][0]).toMatchObject({
      action: "refund.retried", outcome: "success", actor: { type: "user", id: "u-mia", display_name: "Mia" },
      target: { type: "refund", id: "ref_abc" }, metadata: { orderId: 42, amountInCentavos: 15000 },
    });
  });

  it("gives each step its own event, so checking twice is two events", async () => {
    await checkRefundWithXendit("ref_abc");
    await checkRefundWithXendit("ref_abc");
    expect(new Set(durable.mock.calls.map(([e]) => e.operationId)).size).toBe(2);
  });

  it("records a switch to a payout under the Manager's name (epic-crms#914)", async () => {
    await payRefundToAccount("ref_abc");
    expect(storefront.payStorefrontRefundToAccount).toHaveBeenCalledWith("ref_abc");
    expect(durable.mock.calls[0][0]).toMatchObject({ action: "refund.retried", outcome: "success", metadata: { switchedToPayout: true, rail: "xendit-payout" } });
  });

  it("marks a refund Refunded with the amount sent, the reference and the screenshot; the reference never goes into the log (2026-12-13)", async () => {
    await markRefunded("ref_abc", { amount: "₱1,234.50", reference: "BPI-REF-998877", proof: "proof-ref" }, "Returns");
    expect(storefront.recordStorefrontManualRefund).toHaveBeenCalledWith("ref_abc", { amountInCentavos: 123450, proofFileId: "file-1", reference: "BPI-REF-998877", recordedByName: "Mia" });
    expect(durable.mock.calls[0][0]).toMatchObject({ action: "refund.sent_by_hand", module: "Returns", description: expect.stringContaining("₱1,234.50"), metadata: { amountSentInCentavos: 123450 } });
    expect(JSON.stringify(durable.mock.calls)).not.toContain("BPI-REF-998877");
  });

  it.each([
    [{ amount: "0", reference: "BPI-1234", proof: "p" }, "Enter the amount sent, more than ₱0.00."],
    [{ amount: "12.345", reference: "BPI-1234", proof: "p" }, "Enter the amount sent, more than ₱0.00."],
    [{ amount: "100", reference: "", proof: "p" }, "Enter the reference number, 4 to 100 characters."],
    [{ amount: "100", reference: "BPI-1234", proof: "" }, "Attach a screenshot of the transfer."],
  ])("refuses an incomplete Refunded dialog %o before anything is sent", async (input, reason) => {
    expect(await markRefunded("ref_abc", input)).toEqual({ ok: false, reason });
    expect(storefront.recordStorefrontManualRefund).not.toHaveBeenCalled();
  });

  it.each([
    ["retry", () => retryRefund("ref_abc")],
    ["mark refunded", () => markRefunded("ref_abc", { amount: "100", reference: "BPI-REF-998877", proof: "proof-ref" })],
    ["restart", () => restartCancelledOrderRefund(42)],
    ["pay to an account", () => payRefundToAccount("ref_abc")],
  ])("records Staff's refused %s as a failure and moves no money", async (_name, run) => {
    staff.current = { ...staff.current, role: "Staff/Employee" };
    expect(await run()).toEqual({ ok: false, reason: "Only a Manager decides refunds." });
    expect(Object.values(storefront).every((fn) => fn.mock.calls.length === 0)).toBe(true);
    expect(durable).not.toHaveBeenCalled();
    expect(bestEffort.mock.calls[0][0]).toMatchObject({ outcome: "failure", metadata: { reason: "Only a Manager decides refunds." } });
  });

  it("records a refund Xendit refused as a failure with the reason", async () => {
    storefront.retryStorefrontRefund.mockResolvedValue({ ok: false, reason: "Xendit refused the refund." });
    await retryRefund("ref_abc");
    expect(durable).not.toHaveBeenCalled();
    expect(bestEffort.mock.calls[0][0]).toMatchObject({ action: "refund.retried", outcome: "failure", metadata: { reason: "Xendit refused the refund." } });
  });
});
