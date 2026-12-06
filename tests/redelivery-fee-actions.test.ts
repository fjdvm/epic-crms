import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { rebookLalamove, sendRedeliveryFee } from "@/features/orders/failed-delivery-actions";
import { bookStorefrontLalamove, sendStorefrontRedeliveryFee } from "@/lib/storefront";
import { requireModule } from "@/lib/portal/staff";
import { approvals } from "@/features/approvals/server";
import { auditFulfilment, auditFulfilmentDenied } from "@/features/orders/fulfilment-audit";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

const audit = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: vi.fn() }));
vi.mock("@/lib/db", () => ({ database: () => db.sql }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: () => db.sql }));
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: audit, sendAppEmail: vi.fn(), storefrontTicketUrl: (id: number) => `https://shop/t/${id}` }));
vi.mock("@/features/orders/fulfilment-audit", () => ({ auditFulfilment: vi.fn(), auditFulfilmentDenied: vi.fn() }));
vi.mock("@/features/approvals/server", () => ({ approvals: vi.fn() }));
vi.mock("@/lib/storefront", async (actual) => ({
  ...(await actual<typeof import("@/lib/storefront")>()), sendStorefrontRedeliveryFee: vi.fn(), bookStorefrontLalamove: vi.fn(),
}));

let db: TestDatabase;
beforeAll(async () => { db = await startTestDatabase(); }, 60_000);
afterAll(async () => { await db.close(); });

const MANAGER = { id: "m1", username: "mario", name: "Mario Cruz", email: "m@shop.ph", role: "CREOMS Manager" };
const STAFF = { id: "s1", username: "ana", name: "Ana Reyes", email: "a@shop.ph", role: "Staff / Employee" };
const FEE = { id: "fee-1", orderId: 1, amountInCentavos: 14400, invoiceUrl: "https://checkout-staging.xendit.co/web/inv_1", status: "waiting" as const,
  expiresAt: "2026-12-07T13:00:00.000Z", paidAt: null, requestedByName: "Mario Cruz", createdAt: "2026-12-06T13:00:00.000Z" };
const run = vi.fn();

beforeEach(async () => {
  vi.clearAllMocks();
  await db.sql`truncate customers restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Jane Doe', 'jane@example.com')`;
  await db.sql`insert into orders (customer_id, status, fulfillment_method, payment_method) values ('c1', 'dispatched', 'delivery', 'gcash')`;
  await db.sql`insert into failed_deliveries (id, order_id, reason, next_step, customer_message, staff_id, staff_name, source)
    values ('fd-1', 1, 'Recipient unreachable', 'await-customer', 'We could not reach you.', 'lalamove', 'Lalamove', 'lalamove')`;
  // The real workflow runs a Manager's action at once and files a Staff request; this mirrors that split.
  run.mockImplementation(async (staff: { role: string }, _input: unknown, _options: unknown, execute: () => Promise<unknown>) =>
    staff.role === "CREOMS Manager" ? execute() : { ok: false, reason: "Waiting for approval", approvalId: "req-1", status: "waiting-manager" });
  vi.mocked(approvals).mockReturnValue({ run } as never);
  vi.mocked(sendStorefrontRedeliveryFee).mockResolvedValue({ ok: true, fee: FEE, replayed: false });
});

describe("Send redelivery fee", () => {
  it("a Manager sends the pay link once the goods are checked, and it is audited with the amount", async () => {
    vi.mocked(requireModule).mockResolvedValue(MANAGER);
    expect(await sendRedeliveryFee(1, { goodsChecked: true })).toEqual({ ok: true, fee: FEE, replayed: false });
    expect(sendStorefrontRedeliveryFee).toHaveBeenCalledWith(1, { staffId: "mario", staffName: "Mario Cruz" });
    expect(run.mock.calls[0][1]).toEqual({ module: "Fulfilment", action: "order.redelivery-fee", targetId: "1", payload: { attemptId: "fd-1" }, amountInCentavos: 0 });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({
      action: "order.delivery_fee_quoted", module: "Orders", operationId: "order:1:redelivery-fee:fee-1",
      metadata: expect.objectContaining({ redelivery: true, amount_in_centavos: 14400 }),
    }));
  });

  it("Staff get a request waiting for a Manager, and nothing is sent", async () => {
    vi.mocked(requireModule).mockResolvedValue(STAFF);
    expect(await sendRedeliveryFee(1, { goodsChecked: true }, { reason: "The Customer asked" })).toMatchObject({ ok: false, reason: "Waiting for approval", approvalId: "req-1" });
    expect(sendStorefrontRedeliveryFee).not.toHaveBeenCalled();
    expect(auditFulfilmentDenied).not.toHaveBeenCalled();
  });

  it("is refused without the goods check, and without an open failed delivery, before contacting the storefront", async () => {
    vi.mocked(requireModule).mockResolvedValue(MANAGER);
    expect(await sendRedeliveryFee(1, { goodsChecked: false })).toEqual({ ok: false, reason: "Confirm the goods are still good to send first." });
    await db.sql`update failed_deliveries set disposition = 'restock'`;
    expect(await sendRedeliveryFee(1, { goodsChecked: true })).toMatchObject({ ok: false, reason: expect.stringContaining("no failed delivery") });
    expect(sendStorefrontRedeliveryFee).not.toHaveBeenCalled();
    expect(auditFulfilmentDenied).toHaveBeenCalledTimes(2);
  });

  it("passes the storefront's refusal on in plain words, and a replayed link is not audited twice", async () => {
    vi.mocked(requireModule).mockResolvedValue(MANAGER);
    vi.mocked(sendStorefrontRedeliveryFee).mockResolvedValueOnce({ ok: false, reason: "Xendit could not make the pay link: down" });
    expect(await sendRedeliveryFee(1, { goodsChecked: true })).toEqual({ ok: false, reason: "Xendit could not make the pay link: down" });
    vi.mocked(sendStorefrontRedeliveryFee).mockResolvedValueOnce({ ok: true, fee: FEE, replayed: true });
    expect((await sendRedeliveryFee(1, { goodsChecked: true })).ok).toBe(true);
    expect(audit).not.toHaveBeenCalled();
  });

  it("a read-only Role cannot send it", async () => {
    vi.mocked(requireModule).mockResolvedValue({ ...MANAGER, role: "Auditor" });
    expect(await sendRedeliveryFee(1, { goodsChecked: true })).toMatchObject({ ok: false });
    expect(run).not.toHaveBeenCalled();
  });
});

describe("Book Lalamove again", () => {
  it("is refused until the redelivery fee is paid", async () => {
    vi.mocked(requireModule).mockResolvedValue(STAFF);
    expect(await rebookLalamove(1)).toEqual({ ok: false, reason: "The Customer hasn't paid the redelivery fee yet." });
    expect(bookStorefrontLalamove).not.toHaveBeenCalled();
  });

  it("books through the storefront once paid, and audits the rebook on the attempt", async () => {
    vi.mocked(requireModule).mockResolvedValue(STAFF);
    await db.sql`update failed_deliveries set next_step = 'rebook'`;
    vi.mocked(bookStorefrontLalamove).mockResolvedValue({ ok: true, booking: { lalamoveOrderId: "LL2", status: "ASSIGNING_DRIVER", shareLink: "https://share.lalamove.com/2", priceInCentavos: 15000, checkoutQuoteInCentavos: null, replayed: false } });
    expect(await rebookLalamove(1)).toEqual({ ok: true, shareLink: "https://share.lalamove.com/2", priceInCentavos: 15000 });
    expect(auditFulfilment).toHaveBeenCalledWith(1, STAFF, "failed_delivery.rebooked", expect.stringContaining("booked Lalamove again"), expect.objectContaining({ lalamove_order_id: "LL2" }), "fd-1");
  });

  it("says why Lalamove refused", async () => {
    vi.mocked(requireModule).mockResolvedValue(STAFF);
    await db.sql`update failed_deliveries set next_step = 'rebook'`;
    vi.mocked(bookStorefrontLalamove).mockResolvedValue({ ok: false, reason: "Lalamove could not be reached." });
    expect(await rebookLalamove(1)).toEqual({ ok: false, reason: "Lalamove could not be reached." });
    expect(auditFulfilment).not.toHaveBeenCalled();
  });
});
