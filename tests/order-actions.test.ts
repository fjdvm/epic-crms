import { createHash } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelOrder, cancelOrderItems, rejectOrder, approveCancelRequest, declineCancelRequest, loadCancellableOrderItems, cancelPaymentOrder, loadPaymentQueue, markPaid, quoteDeliveryFee as realQuote,
  resendStatusEmail, loadPackingSlip, startPreparing, dispatchOrder, bookLalamoveAndDispatch, updateDispatchRecord, deliverOrder, getFulfilmentBoard, reconcileDeliveryPhoto,
} from "@/features/orders/actions";
import { loadOrder, loadOrders } from "@/features/orders/orders";
import { loadDispatchRecord } from "@/features/orders/dispatch-record-read";
import { database } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { requireModule } from "@/lib/portal/staff";
import { FakePortal, FAKE_CALLBACK, FAKE_PORTAL_URL, FAKE_SECRET, FAKE_SYSTEM, portalFetch } from "./fake-portal";
import { startTestDatabase, type TestDatabase } from "./ticket-database";
import { FakeStorefront, FAKE_SERVICE_SECRET, FAKE_STOREFRONT_URL, storefrontFetch } from "./fake-storefront";

import { FakeFileStorage, PNG } from "./fake-file-storage";

const audit = vi.hoisted(() => vi.fn<import("@/lib/audit-trail").AuditTrail>(async () => {}));
const storage = new FakeFileStorage();
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: audit, get gatewayFileStorage() { return storage; } }));
vi.mock("@/features/files/storage", () => ({
  storageUrl: (url: string) => url,
  directFileStorage: { view: vi.fn((id: string) => storage.view(id)) },
}));

function deliveryPhoto(bytes: Uint8Array = PNG, staffId = "ana") {
  const form = new FormData();
  form.set("photo", storage.readyEvidence("Fulfilment", bytes, staffId));
  return form;
}

const session = vi.hoisted(() => ({ handle: "" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: session.handle }) }) }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ database: vi.fn(() => db.sql) }));
let db: TestDatabase;

/** The Audit Events the fake port was given, by outcome (#744: refused attempts are events too). */
const events = (outcome: "success" | "failure") => audit.mock.calls.map(([event]) => event).filter(event => event.outcome === outcome);

/** The total Staff would have seen on screen: what the database holds for the Order. */
async function shownTotal(id: number, fee: number) {
  const [row] = Number.isSafeInteger(id) ? await db.sql`select subtotal_in_centavos as s, coalesce((to_jsonb(o) ->> 'discount_in_centavos')::int, 0) as d from orders o where id = ${id}` : [];
  return row ? row.s - row.d + fee : 0;
}
const quoteDeliveryFee = async (id: number, fee: number, choice?: Parameters<typeof realQuote>[3]) => realQuote(id, fee, await shownTotal(id, fee), choice);
let storefront: FakeStorefront;
beforeAll(async () => { db = await startTestDatabase(); }, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate ticket_messages, tickets, order_lines, orders, customers restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1', 'Maria Santos', 'maria@example.com')`;
  storage.reset();
  storefront = new FakeStorefront(db.sql);
  vi.stubGlobal("fetch", storefrontFetch(storefront));
  vi.stubEnv("CREOMS_STOREFRONT_URL", FAKE_STOREFRONT_URL);
  vi.stubEnv("CREOMS_SERVICE_SECRET", FAKE_SERVICE_SECRET);
  vi.mocked(requireModule).mockResolvedValue({ id: "ana", username: "ana", name: "Ana", email: "ana@example.com", role: "Staff" });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks(); });
async function order(method = "delivery", status = "placed", payment = "cash-on-delivery") {
  const [row] = await db.sql`insert into orders (customer_id, fulfillment_method, status, payment_method)
    values ('c1', ${method}, ${status}, ${payment}) returning id`;
  return row.id as number;
}
async function signInWithModules(modules: string[]) {
  const portal = new FakePortal();
  portal.addStaff("ben", { id: "ben", username: "ben", name: "Ben", email: "ben@example.com", role: "Staff" }, modules);
  portal.signIn("ben");
  const verifier = "test-proof";
  const authorize = new URL("/api/integrations/authorize", FAKE_PORTAL_URL);
  authorize.search = new URLSearchParams({
    system: FAKE_SYSTEM, redirect_uri: FAKE_CALLBACK, state: "test-state",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  }).toString();
  const granted = await portal.handle(new Request(authorize));
  const code = new URL(granted.headers.get("location")!).searchParams.get("code");
  const exchange = await portal.handle(new Request(`${FAKE_PORTAL_URL}/api/integrations/exchange`, {
    method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${FAKE_SYSTEM}:${FAKE_SECRET}`).toString("base64")}` },
    body: JSON.stringify({ code, redirect_uri: FAKE_CALLBACK, state: "test-state", code_verifier: verifier }),
  }));
  session.handle = (await exchange.json()).handle;
  expect(session.handle).toBeTruthy();
  vi.stubEnv("CREOMS_DEV_BYPASS", "false");
  vi.stubEnv("PORTAL_URL", FAKE_PORTAL_URL);
  vi.stubEnv("PORTAL_SYSTEM_SECRET", FAKE_SECRET);
  vi.stubEnv("PORTAL_SYSTEM_NAME", FAKE_SYSTEM);
  const portalRequest = portalFetch(portal);
  const storefrontRequest = storefrontFetch(storefront);
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    return new URL(request.url).origin === FAKE_PORTAL_URL ? portalRequest(request) : storefrontRequest(request);
  });
  const actual = await vi.importActual<typeof import("@/lib/portal/staff")>("@/lib/portal/staff");
  vi.mocked(requireModule).mockImplementation(actual.requireModule);
  return portal;
}
describe("Order actions", () => {
  it.each(["Auditor"])("keeps packing read-only for %s while allowing packing-slip reads", async role => {
    const id = await order("delivery", "paid", "gcash");
    vi.mocked(requireModule).mockResolvedValue({ id: "owner", username: "owner", name: "Owner", email: "owner@example.com", role });
    expect(await startPreparing(id)).toMatchObject({ ok: false, reason: "Your Role can only view shop work." });
    expect(await loadPackingSlip(id)).toMatchObject({ ok: true, slip: { fulfillmentMethod: "delivery", packedBy: null } });
    expect(storefront.requests).toBe(0);
    expect(events("success")).toEqual([]);
  });

  it("does not accept packing confirmation without the expected Staff identity and time", async () => {
    const id = await order("delivery", "confirmed");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id, status: "preparing", deliveryFeeInCentavos: null, packedBy: { id: "someone-else", name: "Other", at: "invalid" } })));
    expect(await startPreparing(id)).toMatchObject({ ok: false, reason: expect.stringContaining("did not confirm") });
    expect(events("success")).toEqual([]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns the snapshotted address and whole items in a Delivery packing slip", async () => {
    const id = await order("delivery", "paid", "gcash");
    await db.sql`insert into order_delivery_addresses (order_id, street, barangay, city, province, postal_code) values (${id}, '10 Main St', 'San Jose', 'Antipolo', 'Rizal', '1870')`;
    await db.sql`insert into order_lines (order_id, product_name, size_label, quantity) values (${id}, 'Halaya', '500g', 3)`;
    expect(await loadPackingSlip(id)).toMatchObject({ ok: true, slip: { id, customer: { name: "Maria Santos" }, fulfillmentMethod: "delivery", lines: [{ product: "Halaya", size: "500g", quantity: 3 }], address: { street: "10 Main St", city: "Antipolo" }, packedBy: null } });
  });

  it("packs under the Portal Staff identity once and exposes the packing slip", async () => {
    const id = await order("delivery", "confirmed");
    await db.sql`insert into order_lines (order_id, product_name, size_label, quantity) values (${id}, 'Halaya', '250g', 2)`;
    expect(await startPreparing(id)).toMatchObject({ ok: true, order: { status: "preparing" } });
    expect(await loadPackingSlip(id)).toMatchObject({ ok: true, slip: { id, fulfillmentMethod: "delivery", address: null,
      lines: [{ product: "Halaya", size: "250g", quantity: 2 }], packedBy: { id: "ana", name: "Ana", at: expect.any(Date) } } });
    expect(await startPreparing(id)).toMatchObject({ ok: false });
    expect(storefront.packedEvents).toEqual([{ action: "order.packed", actor: { id: "ana", name: "Ana" }, at: expect.any(String) }]);
    expect(events("success")).toEqual([expect.objectContaining({ action: "order.preparing" })]);
  });

  it("accepts a ₱0 Delivery fee on any subtotal and audits it as free delivery", async () => {
    const id = await order();
    await db.sql`update orders set subtotal_in_centavos = 250001 where id = ${id}`;
    expect(await quoteDeliveryFee(id, 0)).toMatchObject({ ok: true, order: { status: "confirmed", deliveryFeeInCentavos: 0 } });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "order.confirmed", description: expect.stringContaining("free delivery") }));
  });

  it("quotes a Delivery fee on a subtotal over ₱2,500 instead of refusing", async () => {
    const id = await order();
    await db.sql`update orders set subtotal_in_centavos = 300000 where id = ${id}`;
    expect(await quoteDeliveryFee(id, 15000)).toMatchObject({ ok: true, order: { deliveryFeeInCentavos: 15000 } });
  });

  it("refuses a confirmation whose total no longer matches and saves nothing", async () => {
    const delivery = await order();
    await db.sql`update orders set subtotal_in_centavos = 100000 where id = ${delivery}`;
    expect(await realQuote(delivery, 15_000, 100_000)).toMatchObject({ ok: false, reason: expect.stringContaining("₱1150.00") });
    expect(storefront.requests).toBe(0);
    expect(events("success")).toEqual([]);
    expect(events("failure")).toEqual([expect.objectContaining({ action: "order.confirmed", description: expect.stringContaining("Ana could not confirm Order #") })]);
    expect(await db.sql`select status from orders where id in ${db.sql([delivery])}`).toEqual([{ status: "placed" }]);
  });

  it("confirms with subtotal, discount, fee and total, and audits order.confirmed with the amounts and Staff", async () => {
    const id = await order();
    await db.sql`update orders set subtotal_in_centavos = 100000 where id = ${id}`;
    expect(await realQuote(id, 15_000, 115_000)).toMatchObject({ ok: true, order: { status: "confirmed", deliveryFeeInCentavos: 15_000 } });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({
      action: "order.confirmed", actor: { type: "user", id: "ana", display_name: "Ana" },
      metadata: { subtotal_in_centavos: 100000, discount_in_centavos: 0, delivery_fee_in_centavos: 15_000, total_in_centavos: 115_000 },
    }));
    expect(await realQuote(id, 15_000, 115_000)).toMatchObject({ ok: false, reason: expect.stringMatching(/already changed/) });
  });

  describe("free delivery locked at confirmation (#580)", () => {
    const qualifying = async (threshold = 250_000) => {
      const id = await order();
      await db.sql`update orders set subtotal_in_centavos = 300000, free_delivery = true, free_delivery_threshold_in_centavos = ${threshold} where id = ${id}`;
      return id;
    };

    it("refuses a fee on a qualifying Order in plain words, with no event and no storefront call", async () => {
      const id = await qualifying();
      expect(await quoteDeliveryFee(id, 15_000)).toEqual({ ok: false, reason: expect.stringContaining("locked at ₱0.00") });
      expect(storefront.requests).toBe(0);
      expect(events("success")).toEqual([]);
      expect(events("failure")).toHaveLength(1);
      expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { status: "placed" } });
    });

    it("confirms a qualifying Order at ₱0 and audits the benefit with the threshold that applied", async () => {
      const id = await qualifying();
      expect(await quoteDeliveryFee(id, 0)).toMatchObject({ ok: true, order: { status: "confirmed", deliveryFeeInCentavos: 0 } });
      expect(audit).toHaveBeenCalledWith(expect.objectContaining({
        action: "order.confirmed",
        metadata: { subtotal_in_centavos: 300000, discount_in_centavos: 0, delivery_fee_in_centavos: 0, total_in_centavos: 300000, free_delivery_applied: true, free_delivery_threshold_in_centavos: 250_000 },
      }));
    });

    it("lets the saved rule decide, not the current threshold", async () => {
      const id = await qualifying(250_000);
      await db.sql`update orders set subtotal_in_centavos = 100000 where id = ${id}`;
      expect(await quoteDeliveryFee(id, 15_000)).toMatchObject({ ok: false });
      expect(await quoteDeliveryFee(id, 0)).toMatchObject({ ok: true });
    });

    it("does not lock an Order saved as not qualifying: a fee is needed, and ₱0 by hand is accepted", async () => {
      const id = await order();
      await db.sql`update orders set subtotal_in_centavos = 300000, free_delivery = false, free_delivery_threshold_in_centavos = 500000 where id = ${id}`;
      expect(await quoteDeliveryFee(id, Number.NaN)).toMatchObject({ ok: false });
      expect(await quoteDeliveryFee(id, 0)).toMatchObject({ ok: true, order: { deliveryFeeInCentavos: 0 } });
      expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "order.confirmed", metadata: expect.not.objectContaining({ free_delivery_applied: true }) }));
    });

  });

  it.each(["confirmed", "awaiting payment", "paid", "preparing"])("requires a new quote after cancelling an item from a Free delivery Order in %s", async status => {
    const id = await order("delivery", status, status === "dispatched" ? "gcash" : "cash-on-delivery");
    if (status === "paid") vi.mocked(requireModule).mockResolvedValue({ id: "ana", username: "ana", name: "Ana", email: "ana@example.com", role: "CREOMS Manager" });
    await db.sql`update orders set subtotal_in_centavos = 250001, delivery_fee_in_centavos = 0 where id = ${id}`;
    await db.sql`insert into order_lines (order_id, product_name, quantity, price_in_centavos) values (${id}, 'Keep', 1, 250000)`;
    const [line] = await db.sql`insert into order_lines (order_id, product_name, quantity, price_in_centavos) values (${id}, 'Cancel', 1, 1) returning id`;
    const candidates = await loadCancellableOrderItems(id);
    expect(candidates).toMatchObject({ ok: true, items: [{ product: "Keep" }, { id: line.id, product: "Cancel" }] });
    expect(await quoteDeliveryFee(id, 19000)).toMatchObject({ ok: false });
    expect(await cancelOrderItems(id, [line.id])).toMatchObject({ ok: true, order: { status, deliveryFeeInCentavos: null } });
    const detail = await loadOrder(() => db.sql, id);
    expect(detail).toMatchObject({ ok: true, order: { status, subtotal: 250000 } });
    expect(await quoteDeliveryFee(id, 19000)).toMatchObject({ ok: true, order: { status, deliveryFeeInCentavos: 19000 } });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "order.items_cancelled", actor: { type: "user", id: "ana", display_name: "Ana" } }));
  });

  it("keeps the Order unchanged when item cancellation is refused and asks a Manager for paid items", async () => {
    const id = await order("delivery", "paid");
    expect(await cancelOrderItems(id, [1])).toMatchObject({ ok: false, reason: expect.stringContaining("Request approval") });
    expect(storefront.requests).toBe(0);
    for (const lineIds of [[], [1, 1], [0], [NaN]]) {
      expect(await cancelOrderItems(id, lineIds)).toMatchObject({ ok: false });
    }
    vi.mocked(requireModule).mockResolvedValue({ id: "ana", username: "ana", name: "Ana", email: "ana@example.com", role: "CREOMS Manager" });
    storefront.refusal = "Storefront refused the change.";
    expect(await cancelOrderItems(id, [1])).toEqual({ ok: false, reason: storefront.refusal });
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { status: "paid" } });
    expect(events("success")).toEqual([]);
    // The Staff "Request approval" block, the four malformed picks and the storefront refusal are each a denied attempt.
    expect(events("failure")).toHaveLength(6);
    expect(events("failure")[0]).toMatchObject({
      action: "order.items_cancelled", module: "Orders", actor: { type: "user", id: "ana", display_name: "Ana" },
      target: { type: "order", id: String(id), display_name: `Order #${id}` }, metadata: { reason: expect.stringContaining("Request approval") },
    });
  });

  it("refuses direct calls when the Portal grants Payments and Fulfilment but no Orders Module", async () => {
    await signInWithModules(["Payments", "Fulfilment"]);
    for (const action of [() => quoteDeliveryFee(1, 15000), () => cancelOrder(1)]) {
      await expect(action()).rejects.toMatchObject({ digest: expect.stringContaining("/no-access") });
    }
    expect(storefront.requests).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("reports an unavailable database without sending a change", async () => {
    vi.mocked(database).mockImplementationOnce(() => { throw new Error("Database offline"); });
    expect(await quoteDeliveryFee(1, 15000)).toEqual({ ok: false, reason: "Order is temporarily unavailable." });
    expect(storefront.requests).toBe(0);
  });
  it("does not report success when the storefront confirms a different fee", async () => {
    const id = await order();
    vi.stubGlobal("fetch", async () => Response.json({ id, status: "confirmed", deliveryFeeInCentavos: 1 }));
    expect(await quoteDeliveryFee(id, 15000)).toMatchObject({ ok: false, reason: expect.stringContaining("Refresh the Order") });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("does not report an uncertain response as changed or retry the write", async () => {
    const id = await order();
    storefront.unavailable = true;
    expect(await quoteDeliveryFee(id, 15000)).toMatchObject({ ok: false, reason: expect.stringContaining("Refresh the Order") });
    expect(storefront.requests).toBe(1);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("allows only one of two simultaneous confirmations", async () => {
    const id = await order();
    const results = await Promise.all([quoteDeliveryFee(id, 15000), quoteDeliveryFee(id, 20000)]);
    expect(results.filter(result => result.ok)).toHaveLength(1);
    expect(results.find(result => !result.ok)).toMatchObject({ ok: false, reason: expect.stringMatching(/already changed/) });
  });
  it("reports missing Orders and an already confirmed Order without sending a change", async () => {
    for (const action of [() => quoteDeliveryFee(999, 0), () => cancelOrder(999)]) {
      expect(await action()).toEqual({ ok: false, reason: "Order was not found." });
    }
    expect(await quoteDeliveryFee(await order("delivery", "dispatched"), 15000)).toEqual({ ok: false, reason: "Order already changed; refresh it before trying again." });
    expect(storefront.requests).toBe(0);
  });
  it("refuses invalid Order numbers before reading or calling the storefront", async () => {
    for (const id of [0, -1, 1.5, NaN, Infinity, "1", null]) {
      for (const action of [() => quoteDeliveryFee(id as number, 0), () => cancelOrder(id as number)]) {
        expect(await action()).toEqual({ ok: false, reason: "Invalid Order number." });
      }
    }
    expect(storefront.requests).toBe(0);
  });
  it("checks the Orders Module on every direct call", async () => {
    const id = await order();
    vi.mocked(requireModule).mockImplementation(async () => { throw new Error("NEXT_REDIRECT:/no-access"); });
    for (const action of [() => quoteDeliveryFee(id, 15000), () => cancelOrder(id)]) {
      await expect(action()).rejects.toThrow("NEXT_REDIRECT:/no-access");
    }
    expect(vi.mocked(requireModule).mock.calls).toEqual([["Orders"], ["Orders"]]);
    expect(storefront.requests).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("refuses a second Staff confirmation as already changed", async () => {
    const id = await order();
    expect((await quoteDeliveryFee(id, 15000)).ok).toBe(true);
    vi.mocked(requireModule).mockResolvedValue({ id: "ben", username: "ben", name: "Ben", email: "ben@example.com", role: "Staff" });
    expect(await quoteDeliveryFee(id, 20000)).toEqual({ ok: false, reason: "Order already changed; refresh it before trying again." });
    expect(storefront.requests).toBe(1);
  });
  it("preserves a storefront refusal and never invalidates the Order as changed", async () => {
    const id = await order();
    storefront.refusal = "The store cannot accept this change right now.";
    expect(await quoteDeliveryFee(id, 15000)).toEqual({ ok: false, reason: storefront.refusal });
    expect(revalidatePath).not.toHaveBeenCalled();
    storefront.refusal = null;
    expect((await quoteDeliveryFee(id, 15000)).ok).toBe(true);
  });
  it("refuses invalid fees without making a storefront request", async () => {
    const id = await order();
    for (const fee of [-1, 0.5, NaN, Infinity, "15000", undefined]) {
      expect(await quoteDeliveryFee(id, fee as number)).toEqual({ ok: false, reason: "Enter a nonnegative whole number of centavos." });
    }
    expect(storefront.requests).toBe(0);
  });
  it("cancels up to preparing, and refuses dispatched, delivered and cancelled Orders", async () => {
    for (const status of ["placed", "confirmed", "awaiting payment", "paid", "preparing"]) {
      const id = await order("delivery", status, status === "dispatched" ? "gcash" : "cash-on-delivery");
      expect(await cancelOrder(id)).toEqual({ ok: true, order: { id, status: "cancelled", deliveryFeeInCentavos: null } });
    }
    for (const status of ["dispatched", "delivered", "cancelled"]) {
      const id = await order("delivery", status, status === "dispatched" ? "gcash" : "cash-on-delivery");
      const requests = storefront.requests;
      expect(await cancelOrder(id)).toEqual({ ok: false, reason: "Order already changed; refresh it before trying again." });
      expect(storefront.requests).toBe(requests);
    }
  });
  it("rejects a placed Order only with a reason, and sends the reason to the storefront", async () => {
    const id = await order();
    expect(await rejectOrder(id, "   ")).toEqual({ ok: false, reason: "Say why you are rejecting this Order." });
    const requests = storefront.requests;
    expect(storefront.requests).toBe(requests);
    expect(await rejectOrder(id, " Cannot deliver there ")).toEqual({ ok: true, order: { id, status: "cancelled", deliveryFeeInCentavos: null } });
    const confirmed = await order("delivery", "confirmed", "cash-on-delivery");
    expect(await rejectOrder(confirmed, "Too late")).toEqual({ ok: false, reason: "Order already changed; refresh it before trying again." });
  });
  it("quotes a Delivery fee in centavos and reports confirmation only after the storefront accepts", async () => {
    const id = await order();
    expect(await quoteDeliveryFee(id, 15000)).toEqual({ ok: true, order: { id, status: "confirmed", deliveryFeeInCentavos: 15000 } });
    expect(requireModule).toHaveBeenCalledWith("Orders");
  });
});

describe("Book Lalamove and dispatch", () => {
  it("books through the storefront, dispatches with the share link, and audits the booking and both fees", async () => {
    const id = await order("delivery", "preparing", "gcash");
    expect(await bookLalamoveAndDispatch(id)).toMatchObject({ ok: true, order: { id, status: "dispatched" }, priceInCentavos: 10500, checkoutQuoteInCentavos: 9300 });
    expect(storefront.couriers.get(id)).toEqual({ name: "Lalamove", trackingUrl: `https://share.sandbox.lalamove.com/LL${id}` });
    expect(storefront.lalamoveBookings.get(id)).toEqual({ lalamoveOrderId: `LL${id}`, staffName: "Ana" });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({
      action: "order.dispatched",
      metadata: expect.objectContaining({ lalamove_order_id: `LL${id}`, lalamove_price_in_centavos: 10500, checkout_quote_in_centavos: 9300 }),
    }));
  });

  it("refuses an Order that is not preparing without booking, and passes Lalamove's refusal on in plain words", async () => {
    const placed = await order("delivery", "placed", "gcash");
    expect(await bookLalamoveAndDispatch(placed)).toMatchObject({ ok: false, reason: expect.stringContaining("Only a preparing Order") });
    expect(storefront.lalamoveBookings.size).toBe(0);
    const id = await order("delivery", "preparing", "gcash");
    storefront.lalamoveRefusal = "Lalamove refused the booking: Out of service area";
    expect(await bookLalamoveAndDispatch(id)).toEqual({ ok: false, reason: "Lalamove refused the booking: Out of service area" });
    expect(events("failure")).toEqual([expect.objectContaining({ action: "order.dispatched" }), expect.objectContaining({ action: "order.dispatched" })]);
  });
});

const COURIER = { courier: "Lalamove", trackingUrl: "https://share.lalamove.com/abc" };
const dispatch = (id: number) => dispatchOrder(id, COURIER);

describe("Courier details at dispatch", () => {
  it("refuses a Delivery dispatch without a courier or an https link, before the storefront", async () => {
    const id = await order("delivery", "preparing");
    const requests = storefront.requests;
    for (const input of [undefined, { ...COURIER, courier: "" }, { ...COURIER, courier: "Other" },
      { ...COURIER, trackingUrl: "http://share.lalamove.com/abc" }, { ...COURIER, trackingUrl: "not a link" }, { ...COURIER, trackingUrl: "https://a.com/" + "x".repeat(2100) },
      { ...COURIER, trackingUrl: "https://user:pw@share.lalamove.com/abc" }, { ...COURIER, riderName: "x".repeat(121) }, { ...COURIER, riderName: "Juan 3" }, { ...COURIER, riderPlate: "A".repeat(17) }, { ...COURIER, riderPhone: "12345" }]) {
      expect((await dispatchOrder(id, input)).ok).toBe(false);
    }
    expect(storefront.requests).toBe(requests);
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { status: "preparing" } });
  });
  it("sends the booking with optional rider details and audits only the courier", async () => {
    const id = await order("delivery", "preparing");
    expect(await dispatchOrder(id, { ...COURIER, courier: "Grab", riderName: " Juan ", riderPhone: "0917 123 4567", riderPlate: "" })).toEqual({ ok: true, order: { id, status: "dispatched", deliveryFeeInCentavos: null } });
    expect(storefront.couriers.get(id)).toEqual({ name: "Grab", trackingUrl: COURIER.trackingUrl, riderName: "Juan", riderPhone: "09171234567" });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "order.dispatched", metadata: { old: { courier: null, tracking_url: null }, new: { courier: "Grab", tracking_url: COURIER.trackingUrl } } }));
    expect(JSON.stringify(audit.mock.calls)).not.toContain("0917");
    expect(JSON.stringify(audit.mock.calls)).not.toContain("Juan");
  });
  it("dispatches with the courier alone: no link, no rider", async () => {
    const id = await order("delivery", "preparing");
    expect(await dispatchOrder(id, { courier: "Grab" })).toMatchObject({ ok: true });
    expect(await loadDispatchRecord(db.sql, id, true)).toEqual({ courier: "Grab", trackingUrl: null, rider: { name: null, plate: null, phone: null } });
  });
});

describe("Changing the dispatch record later", () => {
  const dispatched = async () => {
    const id = await order("delivery", "preparing");
    await dispatchOrder(id, { courier: "Lalamove", riderName: "Juan", riderPhone: "0917 123 4567" });
    audit.mockClear(); storefront.requests = 0;
    return id;
  };
  it("adds a link and fixes the rider while dispatched, auditing old and new values without rider details", async () => {
    const id = await dispatched();
    expect(await updateDispatchRecord(id, { courier: "Grab", trackingUrl: "https://grab.example/ride/9", riderName: "Pedro", riderPhone: "0917 123 4567" })).toMatchObject({ ok: true });
    expect(await loadDispatchRecord(db.sql, id, true)).toEqual({ courier: "Grab", trackingUrl: "https://grab.example/ride/9", rider: { name: "Pedro", plate: null, phone: "09171234567" } });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({
      action: "order.dispatch_updated",
      metadata: { old: { courier: "Lalamove", tracking_url: null }, new: { courier: "Grab", tracking_url: "https://grab.example/ride/9" }, rider_details_changed: true },
    }));
    expect(JSON.stringify(audit.mock.calls)).not.toMatch(/Pedro|Juan|0917/);
    expect(JSON.stringify(audit.mock.calls)).toContain("Ana");
  });
  it("can clear the link again, and refuses an unchanged save without calling the storefront", async () => {
    const id = await dispatched();
    expect(await updateDispatchRecord(id, { courier: "Lalamove", trackingUrl: "https://share.lalamove.com/a", riderName: "Juan", riderPhone: "0917 123 4567" })).toMatchObject({ ok: true });
    expect(await updateDispatchRecord(id, { courier: "Lalamove", riderName: "Juan", riderPhone: "0917 123 4567" })).toMatchObject({ ok: true });
    expect((await loadDispatchRecord(db.sql, id, false))?.trackingUrl).toBeNull();
    const requests = storefront.requests;
    expect(await updateDispatchRecord(id, { courier: "Lalamove", riderName: "Juan", riderPhone: "0917 123 4567" })).toMatchObject({ ok: false, reason: expect.stringContaining("Nothing changed") });
    expect(storefront.requests).toBe(requests);
  });
  it("refuses a bad link and an Order that is not dispatched, before the storefront", async () => {
    const id = await dispatched();
    const preparing = await order("delivery", "preparing");
    const delivered = await order("delivery", "delivered", "gcash");
    const requests = storefront.requests;
    expect(await updateDispatchRecord(id, { courier: "Grab", trackingUrl: "http://x.example/a" })).toMatchObject({ ok: false });
    for (const other of [preparing, delivered]) expect(await updateDispatchRecord(other, { courier: "Grab" })).toMatchObject({ ok: false });
    expect(storefront.requests).toBe(requests);
    expect(events("success")).toEqual([]);
  });
  it("keeps the old record and the audit empty when the storefront refuses", async () => {
    const id = await dispatched();
    storefront.refusal = "Order already changed.";
    expect(await updateDispatchRecord(id, { courier: "Grab", trackingUrl: "https://grab.example/ride/9" })).toEqual({ ok: false, reason: "Order already changed." });
    expect((await loadDispatchRecord(db.sql, id, true))?.courier).toBe("Lalamove");
    expect(events("success")).toEqual([]);
  });
  it.each(["Auditor"])("is read-only for %s", async role => {
    const id = await dispatched();
    vi.mocked(requireModule).mockResolvedValue({ id: "o", username: "o", name: "Owner", email: "o@example.com", role });
    expect(await updateDispatchRecord(id, { courier: "Grab" })).toMatchObject({ ok: false, reason: "Your Role can only view shop work." });
    expect(events("success")).toEqual([]);
  });
  it("hands rider details only to a reader who may see them", async () => {
    const id = await dispatched();
    expect(await loadDispatchRecord(db.sql, id, true)).toMatchObject({ rider: { name: "Juan", phone: "09171234567" } });
    const hidden = await loadDispatchRecord(db.sql, id, false);
    expect(hidden).toEqual({ courier: "Lalamove", trackingUrl: null, rider: null });
    expect(JSON.stringify(hidden)).not.toMatch(/Juan|0917/);
  });
  it("reports the storefront's refusal without auditing", async () => {
    const id = await order("delivery", "preparing");
    storefront.refusal = "Another Staff member has already moved this Order.";
    expect(await dispatch(id)).toEqual({ ok: false, reason: storefront.refusal });
    expect(events("success")).toEqual([]);
  });
});

describe("Fulfilment Order actions", () => {
  it("reconciles only the photo recorded on a delivered or received Order", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    storefront.refusal = "Delivery refused.";
    await deliverOrder(id, deliveryPhoto());
    expect((await reconcileDeliveryPhoto(id)).ok).toBe(false);
    expect((await reconcileDeliveryPhoto(999)).ok).toBe(false);
    expect(await reconcileDeliveryPhoto(0)).toEqual({ ok: false, reason: "Invalid Order number." });
    storefront.refusal = null;
    await deliverOrder(id, deliveryPhoto());
    // Simulate a failed promotion of the committed File; refused file-1 is still unrelated.
    storage.files.get("file-2")!.retentionType = "temporary";
    storage.failPromote = true;
    expect((await reconcileDeliveryPhoto(id)).ok).toBe(false);
    expect(storage.files.get("file-2")?.retentionType).toBe("temporary");
    storage.failPromote = false;
    await db.sql`update orders set status = 'received' where id = ${id}`;
    expect(await reconcileDeliveryPhoto(id)).toEqual({ ok: true });
    expect(await reconcileDeliveryPhoto(id)).toEqual({ ok: true });
    expect(storage.files.get("file-1")?.retentionType).toBe("temporary");
    expect(storage.files.get("file-2")?.retentionType).toBe("permanent");
    expect(storefront.requests).toBe(2);
  });

  it("leaves Temporary evidence after malformed responses and transport failures without retrying", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    vi.mocked(revalidatePath).mockClear();
    const replies = [() => new Response("invalid JSON"), () => new Response(null, { status: 204 }),
      () => new Response(null, { status: 503 }), () => { throw new Error("Connection lost"); }];
    for (const reply of replies) {
      const send = vi.fn(async () => reply());
      vi.stubGlobal("fetch", send);
      expect(await deliverOrder(id, deliveryPhoto())).toMatchObject({ ok: false, reason: expect.stringContaining("Refresh the Order") });
      expect(send).toHaveBeenCalledTimes(1);
    }
    expect([...storage.files.values()].map(file => file.retentionType)).toEqual(["temporary", "temporary", "temporary", "temporary"]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("does not repeat a confirmed delivery when making its photo Permanent fails", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    storage.failPromote = true;
    expect(await deliverOrder(id, deliveryPhoto())).toMatchObject({ ok: false, reason: expect.stringContaining("The Order was marked delivered") });
    expect(storefront.requests).toBe(1);
    expect(storage.files.get("file-1")).toMatchObject({ retentionType: "temporary" });
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { status: "delivered", deliveryPhotoFileId: "file-1" } });
  });

  it("does not claim the photo is Permanent when the gateway fails to confirm promotion", async () => {
    const { gatewayFileStorage } = await vi.importActual<typeof import("@/lib/gateway")>("@/lib/gateway");
    vi.spyOn(storage, "promote").mockImplementation(gatewayFileStorage.promote);
    vi.stubEnv("CREOMS_GATEWAY_URL", "https://gateway.test");
    vi.stubEnv("CREOMS_GATEWAY_CALLER_KEY", "fake-gateway-key");
    const send = storefrontFetch(storefront);
    for (const reply of [{}, { id: "another-file", retentionType: "permanent", expiresAt: null },
      { id: "file-1", retentionType: "temporary", expiresAt: "2026-11-02T00:00:00Z" }]) {
      storage.reset();
      const id = await order("delivery", "dispatched", "gcash");
      vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        return request.url.startsWith(FAKE_STOREFRONT_URL) ? send(request) : Promise.resolve(Response.json(reply));
      });
      expect(await deliverOrder(id, deliveryPhoto())).toMatchObject({ ok: false, reason: expect.stringContaining("The Order was marked delivered") });
    }
    expect(storefront.requests).toBe(3);
  });

  it("keeps a refused Delivery photo Temporary and says the Order was not changed", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    storefront.refusal = "The Order is no longer dispatched.";
    expect(await deliverOrder(id, deliveryPhoto())).toEqual({ ok: false, reason: storefront.refusal });
    expect(storage.files.get("file-1")).toMatchObject({ retentionType: "temporary" });
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { status: "dispatched", deliveryPhotoFileId: null } });
    expect(storefront.requests).toBe(1);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("requires a Delivery photo before contacting the storefront", async () => {
    expect(await deliverOrder(await order("delivery", "dispatched", "gcash"))).toEqual({
      ok: false, reason: "Choose exactly one Delivery photo.",
    });
    expect(storefront.requests).toBe(0);
    expect(storage.files.size).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses raw bytes, bare File ids and multiple references before contacting the storefront", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    const bytes = new FormData(); bytes.set("photo", new File([PNG], "delivery.png"));
    const bare = new FormData(); bare.set("photo", "file-from-browser");
    const duplicate = deliveryPhoto(); duplicate.append("photo", "second-reference");
    for (const form of [bytes, bare, duplicate]) {
      expect(await deliverOrder(id, form)).toEqual({ ok: false, reason: "Choose exactly one Delivery photo." });
    }
    expect(storefront.requests).toBe(0);
  });

  it("does not contact the storefront if the photo cannot be stored", async () => {
    storage.failUpload = true;
    expect(await deliverOrder(await order("delivery", "dispatched", "gcash"), deliveryPhoto())).toEqual({
      ok: false, reason: "Delivery photo could not be stored. The Order was not marked delivered.",
    });
    expect(storefront.requests).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("keeps delivery evidence after an accepted write whose response was lost, without retrying", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      await storefront.handle(new Request(input, init));
      throw new Error("Response lost after commit");
    });
    expect(await deliverOrder(id, deliveryPhoto())).toMatchObject({ ok: false, reason: expect.stringContaining("Refresh the Order") });
    expect(storefront.requests).toBe(1);
    expect(storage.files.get("file-1")).toMatchObject({ retentionType: "temporary" });
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { status: "delivered", deliveryPhotoFileId: "file-1" } });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(await reconcileDeliveryPhoto(id)).toEqual({ ok: true });
    expect(storage.files.get("file-1")).toMatchObject({ retentionType: "permanent" });
    expect(storefront.requests).toBe(1);
  });

  it("requires the storefront to confirm the photo id as well as the status", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    for (const deliveryPhotoFileId of [undefined, "another-photo"]) {
      const send = vi.fn(async () => Response.json({ id, status: "delivered", deliveryFeeInCentavos: null, deliveryPhotoFileId }));
      vi.stubGlobal("fetch", send);
      expect(await deliverOrder(id, deliveryPhoto())).toMatchObject({ ok: false, reason: expect.stringContaining("Refresh the Order") });
      expect(send).toHaveBeenCalledTimes(1);
    }
    expect([...storage.files.values()].map(file => file.retentionType)).toEqual(["temporary", "temporary"]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("does not replace or remove an attached Delivery photo", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    expect((await deliverOrder(id, deliveryPhoto())).ok).toBe(true);
    expect(await deliverOrder(id, deliveryPhoto())).toMatchObject({ ok: false, reason: expect.stringContaining("already changed") });
    expect(storage.files.get("file-1")?.retentionType).toBe("permanent");
    expect(storage.files.get("file-2")?.retentionType).toBe("temporary");
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { deliveryPhotoFileId: "file-1" } });
    expect(storefront.requests).toBe(1);
  });

  it("reads legacy delivered Orders as No photo, including before the storefront schema changes", async () => {
    const id = await order("delivery", "delivered");
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { deliveryPhotoFileId: null } });
    const legacy = await startTestDatabase();
    try {
      await legacy.sql`alter table orders drop column delivery_photo_file_id`;
      await legacy.sql`insert into customers (id, full_name, email) values ('legacy', 'Maria', 'legacy@example.com')`;
      const [row] = await legacy.sql`insert into orders (customer_id, status) values ('legacy', 'delivered') returning id`;
      expect(await loadOrder(() => legacy.sql, row.id)).toMatchObject({ ok: true, order: { deliveryPhotoFileId: null, deliveryPhotoRemovedAt: null } });
    } finally {
      await legacy.close();
    }
  }, 30_000);

  it("reads a removed Delivery photo as removed, not as No photo", async () => {
    const id = await order("delivery", "delivered");
    await db.sql`update orders set delivery_photo_file_id = null, delivery_photo_removed_at = '2026-10-30T00:00:00Z' where id = ${id}`;
    expect(await loadOrder(() => db.sql, id)).toMatchObject({
      ok: true, order: { deliveryPhotoFileId: null, deliveryPhotoRemovedAt: new Date("2026-10-30T00:00:00Z") },
    });
    const never = await order("delivery", "delivered");
    expect(await loadOrder(() => db.sql, never)).toMatchObject({ ok: true, order: { deliveryPhotoRemovedAt: null } });
  });

  it("denies Orders and Payments Staff, and rechecks a revoked Fulfilment grant", async () => {
    const id = await order("delivery", "confirmed");
    const portal = await signInWithModules(["Orders", "Payments"]);
    for (const action of [() => startPreparing(id), () => dispatchOrder(id), () => deliverOrder(id), () => reconcileDeliveryPhoto(id), getFulfilmentBoard]) {
      await expect(action()).rejects.toMatchObject({ digest: expect.stringContaining("/no-access") });
    }
    expect(storefront.requests).toBe(0);
    portal.grant("ben", "Fulfilment");
    expect((await startPreparing(id)).ok).toBe(true);
    portal.revoke("ben", "Fulfilment");
    await expect(dispatchOrder(id)).rejects.toMatchObject({ digest: expect.stringContaining("/no-access") });
    await expect(deliverOrder(id)).rejects.toMatchObject({ digest: expect.stringContaining("/no-access") });
    await expect(reconcileDeliveryPhoto(id)).rejects.toMatchObject({ digest: expect.stringContaining("/no-access") });
    expect(storage.files.size).toBe(0);
    expect(storefront.requests).toBe(1);
  });

  it("refuses out-of-order moves and unpaid Orders before sending a request", async () => {
    for (const status of ["placed", "awaiting payment", "preparing", "dispatched", "delivered", "cancelled"]) {
      expect(await startPreparing(await order("delivery", status, status === "dispatched" ? "gcash" : "cash-on-delivery"))).toMatchObject({ ok: false, reason: expect.stringContaining("not ready to prepare") });
    }
    expect((await startPreparing(await order("delivery", "confirmed", "gcash"))).ok).toBe(false);
    for (const status of ["placed", "confirmed", "awaiting payment", "paid", "dispatched", "delivered", "cancelled"]) {
      expect(await dispatchOrder(await order("delivery", status, status === "dispatched" ? "gcash" : "cash-on-delivery"))).toMatchObject({ ok: false, reason: expect.stringContaining("Only a preparing Order") });
    }
    for (const status of ["placed", "confirmed", "awaiting payment", "paid", "preparing", "delivered", "cancelled"]) {
      expect(await deliverOrder(await order("delivery", status, status === "dispatched" ? "gcash" : "cash-on-delivery"))).toMatchObject({ ok: false, reason: expect.stringContaining("Only a dispatched Order") });
    }
    expect(storefront.requests).toBe(0);
  });

  it("audits pack, dispatch, dispatch update and delivered once each, and a refusal as a denied attempt (#746)", async () => {
    const id = await order("delivery", "confirmed");
    expect((await startPreparing(id)).ok).toBe(true);
    expect((await dispatchOrder(id, COURIER)).ok).toBe(true);
    expect((await updateDispatchRecord(id, { ...COURIER, trackingUrl: "https://grab.test/changed" })).ok).toBe(true);
    expect((await deliverOrder(id, deliveryPhoto(), 0)).ok).toBe(true);
    const done = events("success").filter(event => event.module === "Fulfilment").map(event => event.action);
    expect(done).toEqual(["order.preparing", "order.dispatched", "order.dispatch_updated", "order.delivered", "order.delivery_photo_attached"]);
    expect(events("failure")).toEqual([]);

    // Each refusal names the person, Order and reason, with ids only; a replay of the same refusal keeps one operation identity.
    const stale = await order("delivery", "delivered");
    for (const move of [() => startPreparing(stale), () => dispatchOrder(stale, COURIER), () => updateDispatchRecord(stale, COURIER), () => deliverOrder(stale, deliveryPhoto())]) {
      expect((await move()).ok).toBe(false);
    }
    expect((await dispatchOrder(stale, COURIER)).ok).toBe(false);
    const denied = events("failure");
    expect(denied.map(event => event.action)).toEqual(["order.preparing", "order.dispatched", "order.dispatch_updated", "order.delivered", "order.dispatched"]);
    expect(denied[0]).toMatchObject({ outcome: "failure", module: "Fulfilment", target: { type: "order", id: String(stale) }, actor: expect.objectContaining({ id: "ana" }),
      description: expect.stringContaining("Ana could not start preparing"), metadata: { reason: expect.stringContaining("not ready to prepare") } });
    expect(denied[4].operationId).toBe(denied[1].operationId);
    expect(new Set(denied.slice(0, 4).map(event => event.operationId)).size).toBe(4);
    expect(JSON.stringify(denied)).not.toMatch(/maria@example|0917/);
  });

  it("records a read-only Role and a storefront refusal on a Fulfilment move as denied attempts (#746)", async () => {
    storefront.refusal = "Another Staff member has already moved this Order.";
    expect((await startPreparing(await order("delivery", "confirmed"))).ok).toBe(false);
    expect(events("failure")).toEqual([expect.objectContaining({ action: "order.preparing", metadata: { reason: storefront.refusal } })]);
    expect(events("success")).toEqual([]);
    storefront.refusal = null;
    vi.mocked(requireModule).mockResolvedValue({ id: "ada", username: "ada", name: "Ada", email: "ada@example.com", role: "Auditor" });
    expect(await dispatchOrder(await order("delivery", "preparing"), COURIER)).toMatchObject({ ok: false, reason: "Your Role can only view shop work." });
    expect(events("failure")[1]).toMatchObject({ action: "order.dispatched", actor: expect.objectContaining({ id: "ada" }), metadata: { reason: "Your Role can only view shop work." } });
  });

  it("records no denied attempt when delivery saved but its photo could not be made Permanent (#746)", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    storage.failPromote = true;
    expect(await deliverOrder(id, deliveryPhoto())).toMatchObject({ ok: false, reason: expect.stringContaining("marked delivered") });
    storage.failPromote = false;
    expect(events("failure")).toEqual([]);
    expect(events("success").map(event => event.action)).toEqual(["order.delivered", "order.delivery_photo_attached"]);
  });

  it("allows preparation of paid GCash and confirmed Cash on Delivery Orders", async () => {
    expect((await startPreparing(await order("delivery", "paid", "gcash"))).ok).toBe(true);
    expect((await startPreparing(await order("delivery", "confirmed"))).ok).toBe(true);
  });

  it("preserves the storefront refusal for each move without reporting success", async () => {
    storefront.refusal = "Another Staff member has already moved this Order.";
    for (const [status, move] of [["confirmed", startPreparing], ["preparing", (id: number) => dispatch(id)], ["dispatched", deliverOrder]] as const) {
      expect(await move(await order("delivery", status, status === "dispatched" ? "gcash" : "cash-on-delivery"), deliveryPhoto())).toEqual({ ok: false, reason: storefront.refusal });
    }
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("only confirms one of two Staff making the same move", async () => {
    for (const [status, move] of [["confirmed", startPreparing], ["preparing", (id: number) => dispatch(id)], ["dispatched", deliverOrder]] as const) {
      const id = await order("delivery", status, status === "dispatched" ? "gcash" : "cash-on-delivery");
      const results = await Promise.all([move(id, deliveryPhoto()), move(id, deliveryPhoto())]);
      expect(results.filter(result => result.ok)).toHaveLength(1);
      expect(results.find(result => !result.ok)).toMatchObject({ reason: expect.stringMatching(/already changed/) });
    }
  });
  it("loads the board only with the Fulfilment Module", async () => {
    const id = await order("delivery", "confirmed");
    const result = await getFulfilmentBoard();
    expect(result.ok && result.board.orders).toEqual([expect.objectContaining({ id })]);
    expect(requireModule).toHaveBeenCalledWith("Fulfilment");
  });
  it("marks a dispatched Order delivered through the storefront and records its Delivery time", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    expect(await deliverOrder(id, deliveryPhoto())).toEqual({ ok: true, order: { id, status: "delivered", deliveryFeeInCentavos: null } });
    const { loadFulfilmentBoard } = await import("@/features/orders/fulfilment");
    const result = await loadFulfilmentBoard(() => db.sql);
    expect(result.ok && result.board.orders).toEqual([expect.objectContaining({ id, deliveredAt: expect.any(Date) })]);
    expect(requireModule).toHaveBeenCalledWith("Fulfilment");
    expect(storage.files.get("file-1")).toMatchObject({ retentionType: "permanent" });
  });
  it("dispatches an Order being prepared through the storefront", async () => {
    const id = await order("delivery", "preparing");
    expect(await dispatch(id)).toEqual({ ok: true, order: { id, status: "dispatched", deliveryFeeInCentavos: null } });
    expect(requireModule).toHaveBeenCalledWith("Fulfilment");
  });
  it("starts preparation only after the storefront confirms a payable-ready Order", async () => {
    const id = await order("delivery", "confirmed");
    expect(await startPreparing(id)).toEqual({ ok: true, order: { id, status: "preparing", deliveryFeeInCentavos: null } });
    expect(requireModule).toHaveBeenCalledWith("Fulfilment");
  });
});

describe("the Payments queue", () => {
  it("lists only submitted GCash proofs awaiting payment, oldest proof first, with amount due", async () => {
    const newer = await order("delivery", "awaiting payment");
    const older = await order("delivery", "awaiting payment");
    const textOnly = await order("delivery", "awaiting payment");
    for (const [id, submitted, screenshot] of [
      [newer, "2026-10-22T10:00:00Z", "receipts/new.png"],
      [older, "2026-10-21T10:00:00Z", "receipts/old.png"],
      [textOnly, "2026-10-23T10:00:00Z", null],
    ] as const) {
      await db.sql`update orders set payment_method = 'gcash', gcash_reference_number = ${`ref-${id}`},
        payment_proof_screenshot_pathname = ${screenshot}, payment_proof_submitted_at = ${new Date(submitted)},
        subtotal_in_centavos = 100000, delivery_fee_in_centavos = 15000 where id = ${id}`;
    }
    const paid = await order("delivery", "paid");
    const confirmed = await order("delivery", "confirmed");
    const noProof = await order("delivery", "awaiting payment");
    await db.sql`update orders set payment_method = 'gcash' where id in ${db.sql([paid, confirmed, noProof])}`;
    const cod = await order("delivery", "awaiting payment");
    await db.sql`update orders set gcash_reference_number = 'not-in-queue', payment_proof_submitted_at = now()
      where id in ${db.sql([paid, confirmed, cod])}`;

    const result = await loadPaymentQueue();
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error("expected the Payments queue to load");
    expect(result.orders.map(o => o.id)).toEqual([older, newer, textOnly]);
    expect(result.orders[0]).toMatchObject({
      customer: { id: "c1", name: "Maria Santos" }, total: 115000,
      paymentProof: { reference: `ref-${older}`, screenshot: "receipts/old.png", submittedAt: new Date("2026-10-21T10:00:00Z") },
    });
    expect(result.orders[2].paymentProof.screenshot).toBeNull();
    await db.sql`update orders set payment_proof_file_id = 'file-1' where id = ${newer}`;
    const withFile = await loadPaymentQueue();
    if (!withFile.ok) throw new Error("expected the Payments queue to load");
    expect(withFile.orders.find(o => o.id === newer)!.paymentProof.screenshot).toBe(`/api/orders/${newer}/payment-proof`);
    expect(withFile.orders.find(o => o.id === older)!.paymentProof.screenshot).toBe("receipts/old.png");
    expect(requireModule).toHaveBeenCalledWith("Payments");
  });
});


describe("checking a Payment proof", () => {
  it("marks paid with the signed-in Staff identity, then exposes who and when on the Order", async () => {
    const id = await order("delivery", "awaiting payment");
    await db.sql`update orders set payment_method = 'gcash', gcash_reference_number = '1234567890',
      payment_proof_submitted_at = now() where id = ${id}`;
    expect(await markPaid(id)).toMatchObject({ ok: true, order: { id, status: "paid" } });
    const result = await loadOrder(() => db.sql, id);
    expect(result).toMatchObject({ ok: true, order: {
      status: "paid", paidBy: { id: "ana", name: "Ana", at: expect.any(Date) },
    } });
    expect(await loadPaymentQueue()).toEqual({ ok: true, orders: [] });
    expect(requireModule).toHaveBeenCalledWith("Payments");
  });
});


describe("cancelling from Payments", () => {
  it("lets Payments Staff cancel through preparing and refuses later Orders", async () => {
    for (const status of ["placed", "confirmed", "awaiting payment", "paid", "preparing"]) {
      const id = await order("delivery", status, status === "dispatched" ? "gcash" : "cash-on-delivery");
      expect(await cancelPaymentOrder(id)).toMatchObject({ ok: true, order: { id, status: "cancelled" } });
    }
    for (const status of ["dispatched", "delivered", "cancelled"]) {
      expect(await cancelPaymentOrder(await order("delivery", status, status === "dispatched" ? "gcash" : "cash-on-delivery"))).toEqual({
        ok: false, reason: "Order already changed; refresh it before trying again.",
      });
    }
    expect(vi.mocked(requireModule).mock.calls.every(([module]) => module === "Payments")).toBe(true);
  });
});


describe("Payments refusals", () => {
  async function proof() {
    const id = await order("delivery", "awaiting payment");
    await db.sql`update orders set payment_method = 'gcash', gcash_reference_number = '1234567890',
      payment_proof_submitted_at = now() where id = ${id}`;
    return id;
  }

  it("preserves storefront reasons for marking paid and cancelling, without reporting a change", async () => {
    const id = await proof();
    storefront.refusal = "The Customer has already cancelled this Order.";
    for (const action of [markPaid, cancelPaymentOrder]) {
      expect(await action(id)).toEqual({ ok: false, reason: storefront.refusal });
    }
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { status: "awaiting payment", paidBy: null } });
  });

  it("settles simultaneous payment checks without overwriting the first Staff attribution", async () => {
    const id = await proof();
    vi.mocked(requireModule)
      .mockResolvedValueOnce({ id: "ana", username: "ana", name: "Ana", email: "ana@example.com", role: "Staff" })
      .mockResolvedValueOnce({ id: "ben", username: "ben", name: "Ben", email: "ben@example.com", role: "Staff" });
    const results = await Promise.all([markPaid(id), markPaid(id)]);
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect(results.find(r => !r.ok)).toMatchObject({ ok: false, reason: expect.stringMatching(/already changed/) });
    const result = await loadOrder(() => db.sql, id);
    const winner = results[0].ok ? { id: "ana", name: "Ana" } : { id: "ben", name: "Ben" };
    expect(result).toMatchObject({ ok: true, order: { paidBy: winner } });
    await cancelPaymentOrder(id);
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { status: "cancelled", paidBy: winner } });
  });

  it("refuses stale, non-GCash and unsubmitted proofs", async () => {
    const moved = await proof();
    expect((await markPaid(moved)).ok).toBe(true);
    expect(await markPaid(moved)).toEqual({ ok: false, reason: "Order already changed; refresh it before trying again." });
    for (const method of ["cash-on-delivery", "gcash"]) {
      const id = await order("delivery", "awaiting payment");
      await db.sql`update orders set payment_method = ${method} where id = ${id}`;
      expect(await markPaid(id)).toEqual({ ok: false, reason: "Only an Order paid by GCash, Maya or bank transfer with submitted Payment proof can be marked paid." });
    }
  });

  it("reports uncertainty without retrying or reporting paid", async () => {
    const id = await proof();
    storefront.unavailable = true;
    expect(await markPaid(id)).toMatchObject({ ok: false, reason: expect.stringContaining("Refresh the Order") });
    expect(storefront.requests).toBe(1);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("reports unavailable queue data separately from an empty queue", async () => {
    expect(await loadPaymentQueue()).toEqual({ ok: true, orders: [] });
    vi.mocked(database).mockImplementationOnce(() => { throw new Error("Database offline"); });
    expect(await loadPaymentQueue()).toEqual({ ok: false, reason: "Payments are temporarily unavailable." });
  });

  it("refuses invalid and missing Order numbers for Payments actions", async () => {
    for (const action of [markPaid, cancelPaymentOrder]) {
      expect(await action(0)).toEqual({ ok: false, reason: "Invalid Order number." });
      expect(await action(999)).toEqual({ ok: false, reason: "Order was not found." });
    }
    expect(storefront.requests).toBe(0);
  });
});


describe("Payments Module access", () => {
  it("refuses Orders-only direct calls and rechecks a revoked Payments grant", async () => {
    const id = await order("delivery", "awaiting payment", "gcash");
    await db.sql`update orders set gcash_reference_number = '1234567890', payment_proof_submitted_at = now() where id = ${id}`;
    const portal = await signInWithModules(["Orders", "Fulfilment"]);
    for (const action of [loadPaymentQueue, () => markPaid(id), () => cancelPaymentOrder(id)]) {
      await expect(action()).rejects.toMatchObject({ digest: expect.stringContaining("/no-access") });
    }
    expect(storefront.requests).toBe(0);
    portal.grant("ben", "Payments");
    expect(await loadPaymentQueue()).toMatchObject({ ok: true, orders: [{ id }] });
    expect(await markPaid(id)).toMatchObject({ ok: true, order: { id, status: "paid" } });
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { paidBy: { id: "ben", name: "Ben" } } });
    portal.revoke("ben", "Payments");
    for (const action of [loadPaymentQueue, () => markPaid(id), () => cancelPaymentOrder(id)]) {
      await expect(action()).rejects.toMatchObject({ digest: expect.stringContaining("/no-access") });
    }
    expect(storefront.requests).toBe(1);
  });
});


describe("Order and Payment Audit Events", () => {
  const cases = [
    { action: "order.confirmed", module: "Orders", method: "delivery", status: "placed", run: (id: number) => quoteDeliveryFee(id, 15000), description: "Ana quoted a Delivery fee of ₱150.00 and confirmed Order #" },
    { action: "order.cancelled", module: "Orders", method: "delivery", status: "confirmed", run: cancelOrder, description: "Ana cancelled Order #" },
    { action: "order.cancelled", module: "Payments", method: "delivery", status: "awaiting payment", run: cancelPaymentOrder, description: "Ana cancelled Order #" },
    { action: "payment.marked_paid", module: "Payments", method: "delivery", status: "awaiting payment", run: markPaid, description: "Ana marked Order #" },
  ];
  async function ready(test: typeof cases[number]) {
    const id = await order(test.method, test.status, "gcash");
    await db.sql`update orders set payment_proof_submitted_at = now() where id = ${id}`;
    vi.mocked(requireModule).mockResolvedValue({ id: "portal-user-123", username: "ana", name: "Ana", email: "ana@example.com", role: "Staff" });
    return id;
  }
  it.each(cases)("records exactly one $action event in $module, including after a retry", async test => {
    const id = await ready(test);
    expect((await test.run(id)).ok).toBe(true);
    expect(audit).toHaveBeenCalledExactlyOnceWith({
      action: test.action, module: test.module, outcome: "success",
      actor: { type: "user", id: "portal-user-123", display_name: "Ana" },
      target: { type: "order", id: String(id), display_name: `Order #${id}` },
      description: `${test.description}${id}${test.action === "payment.marked_paid" ? " paid" : ""}.`,
      occurred_at: expect.any(String), operationId: `order:${id}:${test.action}`,
      ...(test.action === "order.confirmed" ? { metadata: expect.objectContaining({ total_in_centavos: expect.any(Number) }) } : {}),
    });
    expect((await test.run(id)).ok).toBe(false);
    expect(events("success")).toHaveLength(1);
  });
  it.each(cases)("keeps the $action change when the audit trail fails", async test => {
    const id = await ready(test);
    const error = new Error("audit offline");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    audit.mockRejectedValueOnce(error);
    expect((await test.run(id)).ok).toBe(true);
    expect(logged).toHaveBeenCalledWith("CREOMS Audit Event could not be recorded", error);
    expect((await test.run(id)).ok).toBe(false);
    expect(audit.mock.calls.filter(([event]) => event.outcome === "success")).toHaveLength(1);
    expect(revalidatePath).toHaveBeenCalledWith(`/orders/${id}`);
    const result = await loadOrder(() => db.sql, id);
    expect(result).toMatchObject({ ok: true, order: { status: test.action === "payment.marked_paid" ? "paid" : test.action === "order.cancelled" ? "cancelled" : "confirmed" } });
  });
  it.each(cases)("does not report a successful $action event after storefront refusal", async test => {
    const id = await ready(test);
    storefront.refusal = "Order already changed.";
    expect((await test.run(id)).ok).toBe(false);
    expect(events("success")).toEqual([]);
  });
  it("records only the winner of concurrent confirmations", async () => {
    const id = await ready(cases[0]);
    const results = await Promise.all([quoteDeliveryFee(id, 15000), quoteDeliveryFee(id, 20000)]);
    expect(results.filter(result => result.ok)).toHaveLength(1);
    expect(events("success")).toHaveLength(1);
  });
  it("does not audit Payment queue reads", async () => {
    await loadPaymentQueue();
    expect(audit).not.toHaveBeenCalled();
  });

});

describe("Fulfilment Audit Events", () => {
  const cases = [
    { status: "preparing", next: "dispatched", run: dispatch, actions: ["order.dispatched"] },
    { status: "dispatched", next: "delivered", run: (id: number) => deliverOrder(id, deliveryPhoto()), actions: ["order.delivered", "order.delivery_photo_attached"] },
  ];
  it.each(cases)("audits $next exactly once across retries", async test => {
    const id = await order("delivery", test.status, test.status === "dispatched" ? "gcash" : "cash-on-delivery");
    vi.mocked(requireModule).mockResolvedValue({ id: "portal-user-123", username: "ana", name: "Ana", email: "ana@example.com", role: "Staff" });
    expect((await test.run(id)).ok).toBe(true);
    expect(audit.mock.calls.map(([event]) => event.action)).toEqual(test.actions);
    for (const action of test.actions) {
      expect(audit).toHaveBeenCalledWith({
        action, module: "Fulfilment", outcome: "success",
        actor: { type: "user", id: "portal-user-123", display_name: "Ana" },
        target: { type: "order", id: String(id), display_name: `Order #${id}` },
        description: expect.stringMatching(new RegExp(`Ana.*Order #${id}`)),
        ...(action === "order.dispatched" ? { metadata: { old: { courier: null, tracking_url: null }, new: { courier: "Lalamove", tracking_url: COURIER.trackingUrl } } } : {}),
        occurred_at: expect.any(String), operationId: `order:${id}:${action}`,
      });
    }
    expect((await test.run(id)).ok).toBe(false);
    expect(events("success")).toHaveLength(test.actions.length);
    expect(events("failure")).toHaveLength(1);
  });
  it.each(cases)("preserves $next when audit fails", async test => {
    const id = await order("delivery", test.status, test.status === "dispatched" ? "gcash" : "cash-on-delivery");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    test.actions.forEach(() => audit.mockRejectedValueOnce(new Error("offline")));
    expect((await test.run(id)).ok).toBe(true);
    expect(logged).toHaveBeenCalledTimes(test.actions.length);
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { status: test.next } });
    expect(revalidatePath).toHaveBeenCalledWith(`/orders/${id}`);
  });
  it.each(cases)("does not audit refused $next", async test => {
    const id = await order("delivery", test.status, test.status === "dispatched" ? "gcash" : "cash-on-delivery");
    storefront.refusal = "Already changed";
    expect((await test.run(id)).ok).toBe(false);
    expect(events("success")).toEqual([]);
  });
  it("audits delivery and attachment even when photo promotion fails, without duplicating on reconciliation", async () => {
    const id = await order("delivery", "dispatched", "gcash");
    storage.failPromote = true;
    expect((await deliverOrder(id, deliveryPhoto())).ok).toBe(false);
    expect(events("success")).toHaveLength(2);
    storage.failPromote = false;
    expect(await reconcileDeliveryPhoto(id)).toEqual({ ok: true });
    expect((await deliverOrder(id, deliveryPhoto())).ok).toBe(false);
    expect(events("success")).toHaveLength(2);
  });
});

describe("resendStatusEmail", () => {
  async function failedEmail(kind = "confirmation", reason = "mailbox full", occurrence: string | null = null) {
    const id = await order("delivery", "confirmed");
    await db.sql`insert into order_email_outcomes (order_id, kind, occurrence, status, reason) values (${id}, ${kind}, ${occurrence}, 'failed', ${reason})`;
    return id;
  }
  const outcomes = async (id: number) => await db.sql`select kind, occurrence, status, reason from order_email_outcomes where order_id = ${id} order by occurrence nulls first`;
  const asRole = (role: string) => vi.mocked(requireModule).mockResolvedValue({ id: "z", username: "z", name: "Zed", email: "z@example.com", role } as never);

  it("resends, clears the failure and audits the person's name", async () => {
    const id = await failedEmail();
    expect(await resendStatusEmail(id, "confirmation")).toEqual({ ok: true });
    expect((await outcomes(id))[0]).toMatchObject({ status: "sent", reason: null });
    expect(storefront.resentEmails).toEqual([{ orderId: id, kind: "confirmation", occurrence: null, staffName: "Ana" }]);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "order.email_resent", description: expect.stringContaining("Ana") }));
    expect((await loadOrder(() => db.sql, id) as { order: { emailFailures: unknown } }).order.emailFailures).toEqual([]);
  });

  it("lists every failed Status email with its reason and no email address", async () => {
    const id = await failedEmail("payment-verified", "rejected maria@example.com");
    await db.sql`insert into order_email_outcomes (order_id, kind, status, reason) values (${id}, 'dispatched', 'sent', null), (${id}, 'preparing', 'retrying', 'later')`;
    const result = await loadOrder(() => db.sql, id);
    expect(result.ok && result.order?.emailFailures).toEqual([{ kind: "payment-verified", occurrence: null, reason: "rejected [email removed]" }]);
  });

  it("resends one rejection without touching the other", async () => {
    const id = await failedEmail("payment-rejected", "bounced", "1");
    await db.sql`insert into order_email_outcomes (order_id, kind, occurrence, status, reason) values (${id}, 'payment-rejected', '2', 'failed', 'bounced again')`;
    expect(await resendStatusEmail(id, "payment-rejected", "2")).toEqual({ ok: true });
    expect((await outcomes(id)).map((o) => [o.occurrence, o.status])).toEqual([["1", "failed"], ["2", "sent"]]);
    expect(storefront.resentEmails).toEqual([{ orderId: id, kind: "payment-rejected", occurrence: "2", staffName: "Ana" }]);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ kind: "payment-rejected", occurrence: "2" }) }));
  });

  it("sends nothing when Notification already accepted it, and still clears the notice and audits", async () => {
    const id = await failedEmail("dispatched");
    storefront.acceptedEmails.add("dispatched");
    expect(await resendStatusEmail(id, "dispatched")).toEqual({ ok: true });
    expect(storefront.resentEmails).toEqual([]);
    expect((await outcomes(id))[0].status).toBe("sent");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ reconciled: true }) }));
  });

  it("a second Resend of the same event is refused and sends nothing more", async () => {
    const id = await failedEmail();
    await resendStatusEmail(id, "confirmation");
    expect((await resendStatusEmail(id, "confirmation")).ok).toBe(false);
    expect(storefront.resentEmails).toHaveLength(1);
    expect(events("success")).toHaveLength(1);
    expect(events("failure")).toEqual([expect.objectContaining({ action: "order.email_resent", description: expect.stringContaining("could not resend") })]);
  });

  it("refuses when the storefront refuses, keeping the failure and recording a denied attempt", async () => {
    const id = await failedEmail();
    storefront.refusal = "Resend is not available right now.";
    expect(await resendStatusEmail(id, "confirmation")).toEqual({ ok: false, reason: "Resend is not available right now." });
    expect((await outcomes(id))[0].status).toBe("failed");
    expect(events("success")).toEqual([]);
    expect(events("failure")).toEqual([expect.objectContaining({ action: "order.email_resent", metadata: { reason: "Resend is not available right now." } })]);
  });

  it("refuses an email that is not failed, or the wrong occurrence, without calling the storefront", async () => {
    const id = await order("delivery", "confirmed");
    await db.sql`insert into order_email_outcomes (order_id, kind, status) values (${id}, 'confirmation', 'sent')`;
    expect((await resendStatusEmail(id, "confirmation")).ok).toBe(false);
    const other = await failedEmail("payment-rejected", "bounced", "1");
    expect((await resendStatusEmail(other, "payment-rejected", "2")).ok).toBe(false);
    expect((await resendStatusEmail(other, "payment-rejected")).ok).toBe(false);
    expect(storefront.resentEmails).toEqual([]);
    expect(events("success")).toEqual([]);
    expect(events("failure")).toHaveLength(3);
  });

  it("refuses an unknown email or a malformed occurrence", async () => {
    const id = await failedEmail();
    expect(await resendStatusEmail(id, "refund")).toEqual({ ok: false, reason: "Unknown email." });
    expect(await resendStatusEmail(id, "confirmation", "1; drop table")).toEqual({ ok: false, reason: "Unknown email." });
    expect(storefront.resentEmails).toEqual([]);
  });

  it("resends a failed refund email once, owned by Returns, audited with the person's name and the Return", async () => {
    const id = await failedEmail("return-refunded", "mailbox full", "7");
    expect(await resendStatusEmail(id, "return-refunded", "7")).toEqual({ ok: true });
    expect(requireModule).toHaveBeenLastCalledWith("Returns");
    expect(storefront.resentEmails).toEqual([{ orderId: id, kind: "return-refunded", occurrence: "7", staffName: "Ana" }]);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "order.email_resent", module: "Returns", description: expect.stringContaining("Ana"), metadata: expect.objectContaining({ kind: "return-refunded", occurrence: "7" }) }));
    expect((await resendStatusEmail(id, "return-refunded", "7")).ok).toBe(false);
    expect(storefront.resentEmails).toHaveLength(1);
    expect(events("success")).toHaveLength(1);
  });

  it("refuses a refund email resend that names no Return", async () => {
    const id = await failedEmail("return-refunded", "mailbox full", "7");
    expect(await resendStatusEmail(id, "return-refunded")).toEqual({ ok: false, reason: "Unknown email." });
    expect(storefront.resentEmails).toEqual([]);
  });

  it("asks for the email's owning Module", async () => {
    const id = await failedEmail("payment-expired");
    await resendStatusEmail(id, "payment-expired");
    expect(requireModule).toHaveBeenLastCalledWith("Payments");
    await resendStatusEmail(id, "preparing");
    expect(requireModule).toHaveBeenLastCalledWith("Fulfilment");
  });

  it("refuses Admin", async () => {
    const id = await failedEmail();
    asRole("Auditor");
    expect(await resendStatusEmail(id, "confirmation")).toEqual({ ok: false, reason: expect.stringContaining("view") });
    expect(storefront.resentEmails).toEqual([]);
  });
});

describe("COD collection", () => {
  async function codOrder(status: string) {
    const id = await order("delivery", status);
    await db.sql`update orders set subtotal_in_centavos = 150000, delivery_fee_in_centavos = 5000 where id = ${id}`;
    return id;
  }
  const collection = (id: number) => db.sql`
    select status, cod_collected_amount_in_centavos as amount, cod_collected_at as at, cod_collected_by_name as by from orders where id = ${id}`.then(rows => rows[0]);

  it("saves the amount, time and Staff member with the delivery", async () => {
    const id = await codOrder("dispatched");
    expect(await deliverOrder(id, deliveryPhoto(), 155000)).toMatchObject({ ok: true, order: { status: "delivered" } });
    expect(await collection(id)).toMatchObject({ status: "delivered", amount: 155000, by: "Ana" });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "order.delivered", metadata: expect.objectContaining({ cod_collected_in_centavos: 155000, cod_collected_by: "Ana", cod_collected_at: expect.any(String), from_status: expect.any(String), to_status: expect.any(String) }) }));
  });
  it("refuses any other amount, or none, with the reason, before the storefront, keeping the status", async () => {
    const id = await codOrder("dispatched");
    const before = storefront.requests;
    for (const amount of [154999, 155001, 0, Number.NaN, undefined]) {
      const result = await deliverOrder(id, deliveryPhoto(), amount);
      expect(result).toEqual({ ok: false, reason: expect.stringContaining("must equal the Order total of ₱1550.00") });
    }
    expect(storefront.requests).toBe(before);
    expect(await collection(id)).toMatchObject({ status: "dispatched", amount: null, at: null });
    expect(events("success")).toEqual([]);
  });
  it("keeps neither the status nor the collection when the storefront save fails", async () => {
    const id = await codOrder("dispatched");
    storefront.refusal = "The save failed.";
    const result = await deliverOrder(id, deliveryPhoto(), 155000);
    expect(result).toEqual({ ok: false, reason: "The save failed." });
    expect(await collection(id)).toMatchObject({ status: "dispatched", amount: null, at: null, by: null });
    storefront.refusal = null;
  });
  it("makes no second record on a retry", async () => {
    const id = await codOrder("dispatched");
    expect((await deliverOrder(id, deliveryPhoto(), 155000)).ok).toBe(true);
    const first = await collection(id);
    expect((await deliverOrder(id, deliveryPhoto(), 155000)).ok).toBe(false);
    expect(await collection(id)).toEqual(first);
  });
  it("loads the collection for the Order page, and null before it", async () => {
    const id = await codOrder("dispatched");
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { codCollection: null } });
    await deliverOrder(id, deliveryPhoto(), 155000);
    expect(await loadOrder(() => db.sql, id)).toMatchObject({ ok: true, order: { codCollection: { amountInCentavos: 155000, byName: "Ana", at: expect.any(Date) } } });
  });
});

describe("a Customer's cancellation request", () => {
  const rid = "22222222-2222-4222-8222-222222222222";
  async function requested(status = "confirmed") {
    const id = await order("delivery", status);
    await db.sql`insert into order_cancel_requests (id, order_id, reason) values (${rid}, ${id}, 'Wrong address')`;
    return id;
  }
  const requestStatus = async () => (await db.sql`select status, decline_reason, decided_by_name from order_cancel_requests where id = ${rid}`)[0];

  it("Staff approve it: the storefront cancels the Order, and the decision is audited with their name", async () => {
    const id = await requested();
    expect(await approveCancelRequest(id, rid)).toMatchObject({ ok: true });
    expect(await requestStatus()).toMatchObject({ status: "approved", decided_by_name: "Ana" });
    expect((await db.sql`select status from orders where id = ${id}`)[0].status).toBe("cancelled");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "order.cancel_request_approved", description: expect.stringContaining("Ana") }));
  });

  it("declining needs a reason, keeps the Order, and a second decision is refused", async () => {
    const id = await requested();
    expect(await declineCancelRequest(id, rid, "  ")).toEqual({ ok: false, reason: "Say why you are declining this request." });
    expect(await declineCancelRequest(id, rid, "Already packed")).toMatchObject({ ok: true });
    expect(await requestStatus()).toMatchObject({ status: "declined", decline_reason: "Already packed" });
    expect((await db.sql`select status from orders where id = ${id}`)[0].status).toBe("confirmed");
    expect(await approveCancelRequest(id, rid)).toEqual({ ok: false, reason: "This request was already decided or withdrawn. Refresh the Order." });
  });

  it("only works on a waiting request for that Order, before payment", async () => {
    const id = await requested();
    const other = await order("delivery", "confirmed");
    expect(await approveCancelRequest(other, rid)).toMatchObject({ ok: false });
    expect(await approveCancelRequest(id, "not-a-uuid")).toMatchObject({ ok: false });
    await db.sql`update orders set status = 'paid' where id = ${id}`;
    expect(await approveCancelRequest(id, rid)).toEqual({ ok: false, reason: "Order already changed; refresh it before trying again." });
  });

  it("Admin and CEO only view: neither can decide", async () => {
    const id = await requested();
    for (const role of ["Auditor"]) {
      vi.mocked(requireModule).mockResolvedValue({ id: "x", username: "x", name: "X", email: "x@example.com", role });
      expect(await approveCancelRequest(id, rid)).toMatchObject({ ok: false });
      expect(await declineCancelRequest(id, rid, "No")).toMatchObject({ ok: false });
    }
    expect((await requestStatus()).status).toBe("waiting");
  });

  it("a Manager can decide too", async () => {
    const id = await requested("awaiting payment");
    vi.mocked(requireModule).mockResolvedValue({ id: "mo", username: "mo", name: "Mo", email: "mo@example.com", role: "CREOMS Manager" });
    expect(await approveCancelRequest(id, rid)).toMatchObject({ ok: true });
    expect(await requestStatus()).toMatchObject({ decided_by_name: "Mo" });
  });

  it("shows up under the Cancel requests tab with a badge, and nowhere else's count", async () => {
    const id = await requested();
    await order("delivery", "confirmed");
    const result = await loadOrders(() => db.sql, { tab: "cancel-requests" });
    expect(result).toMatchObject({ ok: true, list: { counts: { "cancel-requests": 1 }, rows: [{ id, cancelRequested: true }] } });
  });
});

describe("Orders denied-attempt Audit Events (#744)", () => {
  const ana = { id: "portal-ana", username: "ana", name: "Ana", email: "ana@example.com" };
  const denied = () => events("failure");

  it("records a refused rejection with the reason, actor and Order, and nothing else", async () => {
    const id = await order();
    expect(await rejectOrder(id, "  ")).toEqual({ ok: false, reason: "Say why you are rejecting this Order." });
    expect(audit).toHaveBeenCalledExactlyOnceWith({
      action: "order.rejected", module: "Orders", outcome: "failure",
      actor: { type: "user", id: "ana", display_name: "Ana" },
      target: { type: "order", id: String(id), display_name: `Order #${id}` },
      description: `Ana could not reject Order #${id}: Say why you are rejecting this Order.`,
      metadata: { reason: "Say why you are rejecting this Order." }, occurred_at: expect.any(String), operationId: expect.stringContaining(`order:${id}:order.rejected:denied:ana:`),
    });
  });

  it("records one event when the same refused attempt is replayed, and a new one for a different refusal", async () => {
    const id = await order("delivery", "confirmed");
    await rejectOrder(id, "Out of stock");
    await rejectOrder(id, "Out of stock");
    const [first, second] = denied();
    expect(first.operationId).toBe(second.operationId);
    await cancelOrder(await order("delivery", "delivered"));
    expect(new Set(denied().map(event => event.operationId)).size).toBe(2);
  });

  it("records a refused cancellation, in Orders and in Payments", async () => {
    const id = await order("delivery", "delivered");
    expect((await cancelOrder(id)).ok).toBe(false);
    expect((await cancelPaymentOrder(id)).ok).toBe(false);
    expect(denied().map(event => [event.action, event.module])).toEqual([["order.cancelled", "Orders"], ["order.cancelled", "Payments"]]);
    expect(denied()[0].description).toBe(`Ana could not cancel Order #${id}: Order already changed; refresh it before trying again.`);
  });

  it("records a read-only Role's attempt to confirm, and sends nothing to the storefront", async () => {
    const id = await order();
    vi.mocked(requireModule).mockResolvedValue({ ...ana, id: "owner", username: "owner", name: "Owner", role: "Auditor" });
    expect(await quoteDeliveryFee(id, 15_000)).toMatchObject({ ok: false, reason: "Your Role can only view shop work." });
    expect(storefront.requests).toBe(0);
    expect(denied()).toEqual([expect.objectContaining({ action: "order.confirmed", actor: { type: "user", id: "owner", display_name: "Owner" }, description: `Owner could not confirm Order #${id}: Your Role can only view shop work.` })]);
  });

  it("records refused decisions on a Customer's cancel request", async () => {
    const id = await order("delivery", "confirmed");
    const request = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
    expect((await approveCancelRequest(id, request)).ok).toBe(false);
    expect((await declineCancelRequest(id, request, "")).ok).toBe(false);
    expect(denied().map(event => event.action)).toEqual(["order.cancel_request_approved", "order.cancel_request_declined"]);
    expect(denied()[0].description).toContain("could not approve the cancel request for Order #");
  });

  it("records a refused item cancellation with the lines left out of the metadata", async () => {
    const id = await order("delivery", "delivered");
    await cancelOrderItems(id, [1]);
    expect(denied()).toEqual([expect.objectContaining({ action: "order.items_cancelled", metadata: { reason: "Order already changed; refresh it before trying again." } })]);
  });

  it("records a refused fee as a failed attempt and changes nothing", async () => {
    const id = await order();
    expect(await quoteDeliveryFee(id, -1)).toMatchObject({ ok: false });
    expect(denied()).toHaveLength(1);
    expect(events("success")).toEqual([]);
  });

  it("holds no personal data in a denied event", async () => {
    const id = await order();
    await rejectOrder(id, "");
    expect(JSON.stringify(denied())).not.toMatch(/maria|@example\.com/i);
  });

  it("does not let a failing audit trail change the refusal", async () => {
    const id = await order("delivery", "delivered");
    vi.spyOn(console, "error").mockImplementation(() => {});
    audit.mockRejectedValueOnce(new Error("audit offline"));
    expect(await cancelOrder(id)).toMatchObject({ ok: false, reason: expect.stringContaining("already changed") });
  });

  it("records a read-only Role's ask-for-GCash choice as a denied attempt", async () => {
    const { recordAskGcashFirst } = await import("@/features/orders/cod-actions");
    const id = await order();
    vi.mocked(requireModule).mockResolvedValue({ ...ana, role: "Auditor" });
    expect(await recordAskGcashFirst(id)).toEqual({ ok: false, reason: "Your Role can only view shop work." });
    expect(await recordAskGcashFirst(id)).toMatchObject({ ok: false });
    expect(denied()).toHaveLength(2);
    expect(denied()[0]).toMatchObject({ action: "cod_flag.ask_gcash", outcome: "failure", module: "Orders", operationId: `cod-ask-gcash:${id}:denied:portal-ana` });
    expect(denied()[0].operationId).toBe(denied()[1].operationId);
  });
});
