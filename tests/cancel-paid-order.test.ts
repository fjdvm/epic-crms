import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cancelOrder } from "@/features/orders/actions";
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
  const verifier = "cancel-paid-test-proof";
  const url = new URL("/api/integrations/authorize", FAKE_PORTAL_URL);
  url.search = new URLSearchParams({ system: FAKE_SYSTEM, redirect_uri: FAKE_CALLBACK, state: "s", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }).toString();
  const authorized = await portal.handle(new Request(url));
  const exchanged = await portal.handle(new Request(`${FAKE_PORTAL_URL}/api/integrations/exchange`, {
    method: "POST", headers: { authorization: `Basic ${Buffer.from(`${FAKE_SYSTEM}:${FAKE_SECRET}`).toString("base64")}` },
    body: JSON.stringify({ code: new URL(authorized.headers.get("location")!).searchParams.get("code"), state: "s", code_verifier: verifier, redirect_uri: FAKE_CALLBACK }),
  }));
  session.handle = (await exchanged.json()).handle;
}
async function paidOrder(status = "paid") {
  const [row] = await db.sql`insert into orders (customer_id, fulfillment_method, status, payment_method, subtotal_in_centavos, paid_at)
    values ('c1', 'pickup', ${status}, 'gcash', 35500, now()) returning id`;
  return row.id as number;
}

it("Staff cannot cancel a paid Order; they request approval with a reason", async () => {
  const id = await paidOrder();
  await signIn("ana");
  expect(await cancelOrder(id)).toMatchObject({ ok: false, reason: "Cancelling a paid Order refunds the Customer, so a Manager decides. Request approval with a reason." });
  expect(storefront.cancellations).toEqual([]);
  expect(await cancelOrder(id, "Customer asked to cancel")).toMatchObject({ ok: false, reason: "Waiting for approval", approvalId: expect.any(String) });
  expect(storefront.cancellations).toEqual([]);
  const [request] = await db.sql`select action, target_id, amount_in_centavos, reason from crms.approval_requests`;
  expect(request).toMatchObject({ action: "order.cancel-paid", target_id: String(id), amount_in_centavos: "35500", reason: "Customer asked to cancel" });
});

it("a Manager approving the request cancels the Order and refunds it under the Manager's name", async () => {
  const id = await paidOrder("preparing");
  await signIn("ana");
  const asked = await cancelOrder(id, "Out of stock");
  await signIn("mario");
  const [waiting] = await getApprovalRequests("Orders");
  expect(waiting).toMatchObject({ id: (asked as { approvalId: string }).approvalId, action: "order.cancel-paid" });
  expect(await decideApproval("Orders", waiting.id, "approve")).toMatchObject({ ok: true });
  // Staff's reason reaches the storefront, so the Customer sees why.
  expect(storefront.cancellations).toEqual([{ id, staffId: "mario", staffName: "mario Person", reason: "Out of stock" }]);
  const [order] = await db.sql`select status from orders where id = ${id}`;
  expect(order.status).toBe("cancelled");
  const [done] = await db.sql`select status from crms.approval_requests where id = ${waiting.id}`;
  expect(done.status).toBe("completed");
});

it("a Manager cancels a paid Order directly and sees the refund", async () => {
  const id = await paidOrder();
  await signIn("mario");
  expect(await cancelOrder(id)).toMatchObject({ ok: false, reason: "Say why you are cancelling this Order." });
  expect(storefront.cancellations).toEqual([]);
  expect(await cancelOrder(id, "Customer changed their mind")).toMatchObject({ ok: true, order: { id, status: "cancelled" }, refund: { status: "pending", amountInCentavos: 35500, approvedByName: "mario Person" } });
  expect(storefront.cancellations).toEqual([{ id, staffId: "mario", staffName: "mario Person", reason: "Customer changed their mind" }]);
});

it("an unpaid Order still cancels for Staff, with no approval", async () => {
  const [row] = await db.sql`insert into orders (customer_id, fulfillment_method, status, payment_method) values ('c1','pickup','confirmed','cash-on-delivery') returning id`;
  await signIn("ana");
  expect(await cancelOrder(row.id, "Customer asked to cancel")).toMatchObject({ ok: true, order: { status: "cancelled" } });
  expect(await db.sql`select 1 from crms.approval_requests`).toHaveLength(0);
});

it("a submitted ✨ reason is logged as an accepted AI suggestion under the person's name; a typed one is not", async () => {
  const typed = await paidOrder();
  await signIn("ana");
  await cancelOrder(typed, "Customer asked to cancel");
  expect(await db.sql`select 1 from crms.approval_events where action = 'ai_suggestion.accepted'`).toHaveLength(0);

  const drafted = await paidOrder();
  expect(await cancelOrder(drafted, "We are sorry, we cannot fill this Order.", true)).toMatchObject({ reason: "Waiting for approval" });
  const [accepted] = await db.sql`select actor_id, actor_name, details from crms.approval_events where action = 'ai_suggestion.accepted'`;
  expect(accepted).toMatchObject({ actor_id: "ana", actor_name: "ana Person", details: { module: "Orders", suggestionId: "cancel-reason:cancel-paid", targetId: `order:${drafted}` } });
});

it("a refused cancellation logs no accepted AI suggestion", async () => {
  const id = await paidOrder();
  await signIn("ana");
  await cancelOrder(id, "<b>no</b>", true);
  expect(await db.sql`select 1 from crms.approval_events where action = 'ai_suggestion.accepted'`).toHaveLength(0);
});
