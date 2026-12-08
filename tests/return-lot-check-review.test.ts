import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { keepReturnRejected, reopenReturn, requestLotCheckReview } from "@/features/returns/actions";
import { decideApproval } from "@/features/approvals/actions";
import { FakePortal, FAKE_CALLBACK, FAKE_PORTAL_URL, FAKE_SYSTEM, FAKE_SECRET, portalFetch } from "./fake-portal";
import { FakeStorefront, FAKE_SERVICE_SECRET, FAKE_STOREFRONT_URL, storefrontFetch } from "./fake-storefront";
import { FakeFileStorage, PNG } from "./fake-file-storage";
import { REFUND_PROOF_SQL, REFUND_PROOF_TABLES } from "./refund-via";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

const session = vi.hoisted(() => ({ handle: "" }));
const audit = vi.hoisted(() => vi.fn(async (_event: import("@/lib/audit-trail").AuditEvent) => {}));
const storage = new FakeFileStorage();
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: audit, deliverGatewayAuditEvent: audit, get gatewayFileStorage() { return storage; } }));
vi.mock("@/features/files/storage", () => ({ storageUrl: (url: string) => url, directFileStorage: { view: (id: string) => storage.view(id) } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: session.handle }) }), headers: async () => new Headers() }));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => work() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ database: () => db.sql }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => db.sql }));
const stock = vi.hoisted(() => ({ available: new Map<number, number | null>(), down: false }));
vi.mock("@/lib/storefront", async (original) => ({
  ...(await original<typeof import("@/lib/storefront")>()),
  readStock: async (ids: number[]) => stock.down ? null
    : new Map(ids.map((id) => [id, { sizeId: id, quantity: null, reserved: null, available: stock.available.has(id) ? stock.available.get(id)! : 99 }])),
}));
let db: TestDatabase;
let portal: FakePortal;
let storefront: FakeStorefront;
let oldDirectory = false;
const notices: { userIds: string[]; body: string }[] = [];
beforeAll(async () => {
  db = await startTestDatabase();
  await db.sql`create schema crms`;
  await db.sql.unsafe(readFileSync("docs/db/crms-approvals.sql", "utf8")); await db.sql.unsafe(readFileSync("docs/db/crms-access-audit.sql", "utf8"));
  for (const file of REFUND_PROOF_SQL) await db.sql.unsafe(readFileSync(file, "utf8"));
  await db.sql`create table if not exists stock_reservations (id text primary key, order_id integer, state text not null, lines jsonb not null)`;
}, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate crms.approval_requests, crms.approval_events, order_returns, orders, customers, neon_auth."user", stock_reservations restart identity cascade`;
  await db.sql.unsafe(`truncate ${REFUND_PROOF_TABLES}`);
  stock.available.clear(); stock.down = false;
  await db.sql`update crms.approval_settings set limit_in_centavos = 500000`;
  await db.sql`insert into customers (id, full_name, email) values ('c1','Maria','maria@example.com')`;
  await db.sql`insert into neon_auth."user" (id, "emailVerified") values ('c1', true) on conflict do nothing`;
  await db.sql`insert into orders (customer_id, status, payment_method) values ('c1','delivered','gcash')`;
  portal = new FakePortal(); storefront = new FakeStorefront(db.sql, undefined, storage); storage.reset(); notices.length = 0; oldDirectory = false; audit.mockClear();
  for (const [id, role] of Object.entries({ ana: "Staff/Employee", mario: "CRMS Manager", ada: "Auditor", owner: "CEO" })) {
    portal.addStaff(id, { id, username: id, name: `${id} Person`, email: `${id}@example.com`, role }, ["Returns", "Fulfilment"]);
  }
  vi.stubEnv("PORTAL_URL", FAKE_PORTAL_URL); vi.stubEnv("PORTAL_SYSTEM_SECRET", FAKE_SECRET);
  vi.stubEnv("CREOMS_DEV_BYPASS", "false"); vi.stubEnv("CREOMS_STOREFRONT_URL", FAKE_STOREFRONT_URL);
  vi.stubEnv("CREOMS_SERVICE_SECRET", FAKE_SERVICE_SECRET); vi.stubEnv("CREOMS_GATEWAY_URL", "https://gateway.test");
  vi.stubEnv("CREOMS_GATEWAY_CALLER_KEY", "test-key");
  const pf = portalFetch(portal), sf = storefrontFetch(storefront);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init), url = new URL(request.url);
    if (url.origin === FAKE_PORTAL_URL) {
      const response = await pf(request);
      if (oldDirectory && url.pathname === "/api/integrations/recipients") {
        const body = await response.json();
        return Response.json({ staff: body.staff.map(({ role: _role, ...person }: { role: string; id: string }) => person) });
      }
      return response;
    }
    if (url.origin === "https://gateway.test") {
      const body = await request.json(); notices.push(body);
      return Response.json({ notifications: [{ id: `n${notices.length}`, readAt: null }] });
    }
    return sf(request);
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function signIn(id: string) {
  portal.signIn(id);
  const verifier = "approval-test-proof";
  const url = new URL("/api/integrations/authorize", FAKE_PORTAL_URL);
  url.search = new URLSearchParams({ system: FAKE_SYSTEM, redirect_uri: FAKE_CALLBACK, state: "s", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }).toString();
  const authorized = await portal.handle(new Request(url));
  const exchanged = await portal.handle(new Request(`${FAKE_PORTAL_URL}/api/integrations/exchange`, {
    method: "POST", headers: { authorization: `Basic ${Buffer.from(`${FAKE_SYSTEM}:${FAKE_SECRET}`).toString("base64")}` },
    body: JSON.stringify({ code: new URL(authorized.headers.get("location")!).searchParams.get("code"), state: "s", code_verifier: verifier, redirect_uri: FAKE_CALLBACK }),
  }));
  session.handle = (await exchanged.json()).handle;
}

/** A delivered Order with one line (Size 7 on its Reservation) and a Requested Return for it. */
async function requested({ hoursSinceDelivery = 1, amount = 150000, preferred = "refund" } = {}) {
  await db.sql`update orders set subtotal_in_centavos = ${amount}, delivered_at = ${new Date(Date.now() - hoursSinceDelivery * 3_600_000)} where id = 1`;
  const [r] = await db.sql`insert into order_returns (order_id, reason, amount_in_centavos, preferred_resolution) values (1, 'damaged', ${amount}, ${preferred}) returning id`;
  const [line] = await db.sql`insert into order_lines (order_id, product_name, size_label, price_in_centavos, quantity) values (1, 'Halaya tub', 'L', ${amount / 2}, 2) returning id`;
  await db.sql`insert into order_return_items (return_id, order_line_id, product_name, size_label, quantity, price_in_centavos) values (${r.id}, ${line.id}, 'Halaya tub', 'L', 2, ${amount / 2})`;
  await db.sql`insert into stock_reservations values (${`order-${r.id}`}, 1, 'packed', ${db.sql.json([{ orderLineId: line.id, sizeId: 7, quantity: 2 }] as never)}) on conflict do nothing`;
  return Number(r.id);
}

/** A Return the Lot check rejected (or, with `by`, a person). */
async function rejected(by: { type: string; id: string; name: string } = { type: "system", id: "lot-check", name: "Lot check" }) {
  const id = await requested();
  await db.sql`update order_returns set status = 'declined', decline_reason = 'Lot code fsdafsd is not in our records.' where id = ${id}`;
  await db.sql`insert into order_return_history (return_id, status, actor_type, actor_id, actor_name, occurred_at, note)
    values (${id}, 'declined', ${by.type}, ${by.id}, ${by.name}, now(), 'Lot code fsdafsd is not in our records.')`;
  return id;
}
const reviewRequests = async () => db.sql`select * from crms.approval_requests where action = 'return.reopen' order by requested_at`;

it("Staff send a Lot-check rejection to a Manager with a note; the Manager reopens it for review", async () => {
  const id = await rejected();
  await signIn("ana");
  expect(await requestLotCheckReview(id, "  ")).toEqual({ ok: false, reason: "Enter a note for the Manager." });
  expect(await reopenReturn(id, "Reopen")).toMatchObject({ ok: false, reason: expect.stringContaining("Request Manager review") });
  expect(await requestLotCheckReview(id, "The photo shows lot 24A-118.")).toMatchObject({ ok: true });
  expect(await requestLotCheckReview(id, "Again")).toEqual({ ok: false, reason: "A Manager was already asked to review this Return." });
  expect(await reviewRequests()).toMatchObject([{ status: "waiting-manager", reason: "The photo shows lot 24A-118.", requester_id: "ana" }]);

  await signIn("mario");
  // Approving happens on the Return, where the Manager writes their own note.
  const [request] = await reviewRequests();
  expect(await decideApproval("Returns", request.id, "approve")).toMatchObject({ ok: false, reason: "Open the Return and reopen it there." });
  expect(await reopenReturn(id, "IMS had the lot under another name.")).toEqual({ ok: true });
  const [row] = await db.sql`select status, decline_reason from order_returns where id = ${id}`;
  expect(row).toMatchObject({ status: "requested", decline_reason: null });
  const [last] = await db.sql`select * from order_return_history where return_id = ${id} order by id desc limit 1`;
  expect(last).toMatchObject({ status: "requested", actor_type: "staff", actor_id: "mario", note: "IMS had the lot under another name." });
  expect(await reviewRequests()).toMatchObject([{ status: "completed", manager_id: "mario" }]);
  expect(audit.mock.calls.map(([event]) => event.action)).toContain("return.reopened");
  // Pending Review again: it can no longer be reopened, and nothing more can be requested for it.
  expect(await reopenReturn(id, "Again")).toMatchObject({ ok: false });
});

it("a Manager keeps a Lot-check rejection; the Staff request is declined and the Return is unchanged", async () => {
  const id = await rejected();
  await signIn("ana");
  await requestLotCheckReview(id, "Please check IMS.");
  await signIn("mario");
  expect(await keepReturnRejected(id, "  ")).toMatchObject({ ok: false });
  expect(await keepReturnRejected(id, "The code is not on any of our labels.")).toEqual({ ok: true });
  expect(await reviewRequests()).toMatchObject([{ status: "declined", decline_reason: "The code is not on any of our labels." }]);
  const [row] = await db.sql`select status from order_returns where id = ${id}`;
  expect(row.status).toBe("declined");
  expect(await keepReturnRejected(id, "Again")).toMatchObject({ ok: false, reason: expect.stringContaining("No review request") });
});

it("a person's rejection stays final: no review request, no reopen; read-only Roles are refused", async () => {
  const id = await rejected({ type: "staff", id: "mario", name: "mario Person" });
  await signIn("ana");
  expect(await requestLotCheckReview(id, "Please")).toMatchObject({ ok: false, reason: expect.stringContaining("Only a Return the Lot check rejected") });
  await signIn("mario");
  expect(await reopenReturn(id, "Please")).toMatchObject({ ok: false, reason: expect.stringContaining("Only a Return the Lot check rejected") });
  await signIn("ada");
  expect(await reopenReturn(await rejected(), "Please")).toMatchObject({ ok: false });
  expect(await reviewRequests()).toEqual([]);
});
