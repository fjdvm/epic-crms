import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { changeFailedDelivery, loadFailedDeliveryExtras, rebookLalamove } from "@/features/orders/failed-delivery-actions";
import { bookStorefrontLalamove, changeFailedDelivery as changeStorefront } from "@/lib/storefront";
import { requireModule } from "@/lib/portal/staff";
import { auditFulfilment } from "@/features/orders/fulfilment-audit";
import { syncCancellationRequests } from "@/features/orders/cancellation-sync";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: vi.fn() }));
vi.mock("@/lib/db", () => ({ database: () => db.sql }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: () => db.sql }));
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: vi.fn(), sendAppEmail: vi.fn(), storefrontTicketUrl: (id: number) => `https://shop/t/${id}` }));
vi.mock("@/features/orders/fulfilment-audit", () => ({ auditFulfilment: vi.fn(), auditFulfilmentDenied: vi.fn() }));
vi.mock("@/features/approvals/server", () => ({ approvals: vi.fn() }));
vi.mock("@/features/orders/cancellation-sync", () => ({ syncCancellationRequests: vi.fn(async () => ({ created: 1, baselined: false })) }));
vi.mock("@/lib/storefront", async (actual) => ({
  ...(await actual<typeof import("@/lib/storefront")>()), changeFailedDelivery: vi.fn(), bookStorefrontLalamove: vi.fn(),
}));

let db: TestDatabase;
beforeAll(async () => { db = await startTestDatabase(); }, 60_000);
afterAll(async () => { await db.close(); });

const STAFF = { id: "s1", username: "ana", name: "Ana Reyes", email: "a@shop.ph", role: "Staff / Employee" };
const ATTEMPT = "11111111-1111-4111-8111-111111111111";

beforeEach(async () => {
  vi.clearAllMocks();
  await db.sql`truncate customers restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Jane Doe', 'jane@example.com')`;
  await db.sql`insert into orders (customer_id, status, fulfillment_method, payment_method) values ('c1', 'dispatched', 'delivery', 'gcash')`;
  vi.mocked(requireModule).mockResolvedValue(STAFF);
});

describe("Record a failed delivery (owner's decision, 2026-12-07)", () => {
  it("brings the cancellation the storefront opened into Approvals at once, and audits the next step from the reason", async () => {
    vi.mocked(changeStorefront).mockResolvedValue({ ok: true, attemptId: ATTEMPT });
    const update = { action: "record" as const, attemptId: ATTEMPT, reason: "Recipient unreachable", nextStep: "request-cancellation" as const, customerMessage: "Hi" };
    expect(await changeFailedDelivery(1, update)).toEqual({ ok: true, attemptId: ATTEMPT });
    expect(syncCancellationRequests).toHaveBeenCalledTimes(1);
    expect(auditFulfilment).toHaveBeenCalledWith(1, STAFF, "failed_delivery.recorded", expect.any(String), { attempt_id: ATTEMPT, next_step: "request-cancellation" }, ATTEMPT, false);
  });

  it("No rider found is audited as a rebook", async () => {
    vi.mocked(changeStorefront).mockResolvedValue({ ok: true, attemptId: ATTEMPT });
    await changeFailedDelivery(1, { action: "record", attemptId: ATTEMPT, reason: "No rider found", nextStep: "rebook", customerMessage: "Hi" });
    expect(auditFulfilment).toHaveBeenCalledWith(1, STAFF, "failed_delivery.recorded", expect.any(String), { attempt_id: ATTEMPT, next_step: "rebook" }, ATTEMPT, false);
  });
});

describe("Book Lalamove again", () => {
  beforeEach(async () => {
    await db.sql`insert into failed_deliveries (id, order_id, reason, next_step, customer_message, staff_id, staff_name, source)
      values ('fd-1', 1, 'Recipient unreachable', 'request-cancellation', 'We could not reach you.', 'lalamove', 'Lalamove', 'lalamove')`;
  });

  it("is refused for a failure being cancelled and refunded", async () => {
    expect(await rebookLalamove(1)).toEqual({ ok: false, reason: "Only a delivery with no rider found is booked again. This one is being cancelled and refunded." });
    expect(bookStorefrontLalamove).not.toHaveBeenCalled();
  });

  it("books through the storefront after No rider found, and audits the rebook on the attempt", async () => {
    await db.sql`update failed_deliveries set reason = 'No rider found', next_step = 'rebook'`;
    vi.mocked(bookStorefrontLalamove).mockResolvedValue({ ok: true, booking: { lalamoveOrderId: "LL2", status: "ASSIGNING_DRIVER", shareLink: "https://share.lalamove.com/2", priceInCentavos: 15000, checkoutQuoteInCentavos: null, replayed: false } });
    expect(await rebookLalamove(1)).toEqual({ ok: true, shareLink: "https://share.lalamove.com/2", priceInCentavos: 15000 });
    expect(auditFulfilment).toHaveBeenCalledWith(1, STAFF, "failed_delivery.rebooked", expect.stringContaining("booked Lalamove again"), expect.objectContaining({ lalamove_order_id: "LL2" }), "fd-1");
  });

  it("says why Lalamove refused", async () => {
    await db.sql`update failed_deliveries set reason = 'No rider found', next_step = 'rebook'`;
    vi.mocked(bookStorefrontLalamove).mockResolvedValue({ ok: false, reason: "Lalamove could not be reached." });
    expect(await rebookLalamove(1)).toEqual({ ok: false, reason: "Lalamove could not be reached." });
    expect(auditFulfilment).not.toHaveBeenCalled();
  });
});

describe("Old redelivery fees stay readable", () => {
  it("reads the fees sent before redelivery was retired, flagging a late payment for a Manager", async () => {
    await db.sql`insert into failed_deliveries (id, order_id, reason, next_step, customer_message, staff_id, staff_name, source)
      values ('fd-1', 1, 'Recipient unreachable', 'await-customer', 'We could not reach you.', 'lalamove', 'Lalamove', 'lalamove')`;
    await db.sql`insert into order_redelivery_fees (id, order_id, failed_delivery_id, amount_in_centavos, xendit_invoice_id, external_id, invoice_url, expires_at, status, paid_at, requested_by_id, requested_by_name, needs_manager_review)
      values ('fee-1', 1, 'fd-1', 14400, 'inv_1', 'redeliver-1-1', 'https://pay', '2026-12-07T13:00:00Z', 'paid', '2026-12-08T02:00:00Z', 'm1', 'Mario Cruz', true)`;
    expect(await loadFailedDeliveryExtras(1)).toEqual({ ticketId: null, oldFees: [{
      id: "fee-1", amountInCentavos: 14400, status: "paid", paidAt: "2026-12-08T02:00:00.000Z", expiresAt: "2026-12-07T13:00:00.000Z",
      requestedByName: "Mario Cruz", needsManagerReview: true,
    }] });
  });
});
