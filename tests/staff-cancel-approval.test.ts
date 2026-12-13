import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cancelOrder, rejectOrder } from "@/features/orders/actions";
import { decideApproval, getApprovalRequests } from "@/features/approvals/actions";
import { FakePortal, FAKE_CALLBACK, FAKE_PORTAL_URL, FAKE_SYSTEM, FAKE_SECRET, portalFetch } from "./fake-portal";
import { FakeStorefront, FAKE_SERVICE_SECRET, FAKE_STOREFRONT_URL, storefrontFetch } from "./fake-storefront";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

const session = vi.hoisted(() => ({ handle: "" }));
const audit = vi.hoisted(() => vi.fn(async (_event: import("@/lib/audit-trail").AuditEvent) => {}));
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: audit, deliverGatewayAuditEvent: audit, gatewayFileStorage: {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: session.handle }) }), headers: async () => new Headers() }));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => work() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ database: () => db.sql }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => db.sql }));
let db: TestDatabase;
let portal: FakePortal;
let storefront: FakeStorefront;
beforeAll(async () => {
  db = await startTestDatabase();
  await db.sql`create schema crms`;
  await db.sql.unsafe(readFileSync("docs/db/crms-approvals.sql", "utf8")); await db.sql.unsafe(readFileSync("docs/db/crms-access-audit.sql", "utf8"));
  await db.sql.unsafe(readFileSync("docs/db/crms-pending-audit.sql", "utf8"));
}, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate crms.approval_requests, crms.approval_events, orders, customers restart identity cascade`;
  await db.sql`insert into customers (id, full_name, email) values ('c1','Maria','maria@example.com')`;
  portal = new FakePortal(); storefront = new FakeStorefront(db.sql); audit.mockClear();
  for (const [id, role] of Object.entries({ ana: "Staff/Employee", mario: "CRMS Manager" })) {
    portal.addStaff(id, { id, username: id, name: `${id} Person`, email: `${id}@example.com`, role }, ["Orders"]);
  }
  vi.stubEnv("PORTAL_URL", FAKE_PORTAL_URL); vi.stubEnv("PORTAL_SYSTEM_SECRET", FAKE_SECRET);
  vi.stubEnv("CREOMS_DEV_BYPASS", "false"); vi.stubEnv("CREOMS_STOREFRONT_URL", FAKE_STOREFRONT_URL);
  vi.stubEnv("CREOMS_SERVICE_SECRET", FAKE_SERVICE_SECRET);
  const pf = portalFetch(portal), sf = storefrontFetch(storefront);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    return new URL(request.url).origin === FAKE_PORTAL_URL ? pf(request) : sf(request);
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function signIn(id: string) {
  portal.signIn(id);
  const verifier = "staff-cancel-approval-proof";
  const url = new URL("/api/integrations/authorize", FAKE_PORTAL_URL);
  url.search = new URLSearchParams({ system: FAKE_SYSTEM, redirect_uri: FAKE_CALLBACK, state: "s", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }).toString();
  const authorized = await portal.handle(new Request(url));
  const exchanged = await portal.handle(new Request(`${FAKE_PORTAL_URL}/api/integrations/exchange`, {
    method: "POST", headers: { authorization: `Basic ${Buffer.from(`${FAKE_SYSTEM}:${FAKE_SECRET}`).toString("base64")}` },
    body: JSON.stringify({ code: new URL(authorized.headers.get("location")!).searchParams.get("code"), state: "s", code_verifier: verifier, redirect_uri: FAKE_CALLBACK }),
  }));
  session.handle = (await exchanged.json()).handle;
}
async function unpaidOrder(status = "placed") {
  const [row] = await db.sql`insert into orders (customer_id, fulfillment_method, status, payment_method, subtotal_in_centavos)
    values ('c1', 'delivery', ${status}, 'cash-on-delivery', 21900) returning id`;
  return row.id as number;
}
const statusOf = async (id: number) => (await db.sql`select status from orders where id = ${id}`)[0].status as string;

// Owner's decision, 2026-12-04: Staff turning an Order down (Reject, or cancelling one that is not paid) is a Manager's decision.
it("Staff rejecting a placed Order sends a request to a Manager and leaves the Order placed", async () => {
  const id = await unpaidOrder();
  await signIn("ana");
  expect(await rejectOrder(id, "Other: We cannot deliver to this address")).toMatchObject({ ok: false, reason: "Waiting for approval", approvalId: expect.any(String) });
  expect(storefront.cancellations).toEqual([]);
  expect(await statusOf(id)).toBe("placed");
  const [request] = await db.sql`select action, target_id, reason, requester_id, status from crms.approval_requests`;
  expect(request).toMatchObject({ action: "order.reject", target_id: String(id), reason: "Other: We cannot deliver to this address", requester_id: "ana", status: "waiting-manager" });
  // A request is not a refused rejection.
  expect(audit.mock.calls.map(([event]) => event).filter(event => event.action === "order.rejected" && event.outcome === "failure")).toEqual([]);
});

it("a Manager approving the rejection cancels the Order under the Manager's name, with Staff's reason for the Customer", async () => {
  const id = await unpaidOrder();
  await signIn("ana");
  const asked = await rejectOrder(id, "Other: Out of stock");
  await signIn("mario");
  const [waiting] = await getApprovalRequests("Orders");
  expect(waiting).toMatchObject({ id: (asked as { approvalId: string }).approvalId, action: "order.reject" });
  expect(await decideApproval("Orders", waiting.id, "approve")).toMatchObject({ ok: true });
  expect(storefront.cancellations).toEqual([{ id, staffId: "mario", staffName: "mario Person", reason: "Other: Out of stock" }]);
  expect(await statusOf(id)).toBe("cancelled");
  const [done] = await db.sql`select status from crms.approval_requests where id = ${waiting.id}`;
  expect(done.status).toBe("completed");
});

it("a Manager declining the rejection keeps the Order placed", async () => {
  const id = await unpaidOrder();
  await signIn("ana");
  await rejectOrder(id, "Other: Out of stock");
  await signIn("mario");
  const [waiting] = await getApprovalRequests("Orders");
  expect(await decideApproval("Orders", waiting.id, "decline", "We have stock")).toMatchObject({ ok: true });
  expect(storefront.cancellations).toEqual([]);
  expect(await statusOf(id)).toBe("placed");
});

it("a Manager rejects or cancels an unpaid Order directly, with no request", async () => {
  const placed = await unpaidOrder();
  const confirmed = await unpaidOrder("confirmed");
  await signIn("mario");
  expect(await rejectOrder(placed, "Other: Out of stock")).toMatchObject({ ok: true, order: { id: placed, status: "cancelled" } });
  expect(await cancelOrder(confirmed, "Customer asked to cancel")).toMatchObject({ ok: true, order: { id: confirmed, status: "cancelled" } });
  expect(await db.sql`select 1 from crms.approval_requests`).toHaveLength(0);
});

it("Staff cancelling an unpaid Order send a request; the Manager's approval cancels it", async () => {
  const id = await unpaidOrder("confirmed");
  await signIn("ana");
  expect(await cancelOrder(id, "Customer asked to cancel")).toMatchObject({ ok: false, reason: "Waiting for approval", approvalId: expect.any(String) });
  expect(storefront.cancellations).toEqual([]);
  const [request] = await db.sql`select action, reason from crms.approval_requests`;
  expect(request).toMatchObject({ action: "order.cancel-unpaid", reason: "Customer asked to cancel" });
  await signIn("mario");
  const [waiting] = await getApprovalRequests("Orders");
  expect(await decideApproval("Orders", waiting.id, "approve")).toMatchObject({ ok: true });
  expect(storefront.cancellations).toEqual([{ id, staffId: "mario", staffName: "mario Person", reason: "Customer asked to cancel" }]);
  expect(await statusOf(id)).toBe("cancelled");
});

it("Staff cannot send a second request while one waits for this Order", async () => {
  const id = await unpaidOrder();
  await signIn("ana");
  await rejectOrder(id, "Other: Out of stock");
  expect(await rejectOrder(id, "Other: Out of stock")).toEqual({ ok: false, reason: "A Manager is already reviewing a request to cancel this Order." });
  expect(await cancelOrder(id, "Other: Customer asked")).toEqual({ ok: false, reason: "A Manager is already reviewing a request to cancel this Order." });
  expect(await db.sql`select 1 from crms.approval_requests`).toHaveLength(1);
});
