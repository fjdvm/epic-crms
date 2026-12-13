import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { refundReturn, refundReturnByHand } from "@/features/returns/refund-return-actions";
import { retryReturnWriteOff } from "@/features/returns/lot-actions";
import { declineAsCourierDamage } from "@/features/returns/courier-damage-actions";
import { COURIER_DAMAGE_REASON } from "@/features/returns/courier-damage";
import { requestReturnDecision } from "@/features/returns/actions";
import { decideApproval, getApprovalRequests } from "@/features/approvals/actions";

import { FakePortal, FAKE_CALLBACK, FAKE_PORTAL_URL, FAKE_SYSTEM, FAKE_SECRET, portalFetch } from "./fake-portal";
import { FakeStorefront, FAKE_SERVICE_SECRET, FAKE_STOREFRONT_URL, storefrontFetch } from "./fake-storefront";
import { FakeFileStorage, PNG } from "./fake-file-storage";
import { REFUND_PROOF_SQL, REFUND_PROOF_TABLES } from "./refund-via";
import { startTestDatabase, type TestDatabase } from "./ticket-database";

const session = vi.hoisted(() => ({ handle: "" }));
const audit = vi.hoisted(() => vi.fn(async (_event: import("@/lib/audit-trail").AuditEvent) => {}));
const storage = new FakeFileStorage();
vi.mock("@/lib/gateway", () => ({ gatewayAuditTrail: audit, deliverGatewayAuditEvent: audit, get gatewayFileStorage() { return storage; }, sendAppEmail: vi.fn(), storefrontTicketUrl: (id: number) => `https://shop.test/support/${id}` }));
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
const tickets = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("@/features/tickets/new-ticket", () => ({ openTicket: tickets.open }));
vi.mock("@/features/tickets/tickets-audit", () => ({ auditTicketSuccess: vi.fn() }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: () => ({}), ticketsWriterDatabase: () => ({}) }));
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

async function readyForRefund(amount = 150000) {
  const id = await requested({ amount });
  await db.sql`update order_returns set status = 'approved', final_resolution = 'refund', goods_required = false where id = ${id}`;
  return id;
}

it("a Manager opens a Return's refund to be sent by hand, named after them; the Return waits until it is marked Refunded", async () => {
  const id = await readyForRefund();
  await signIn("mario");
  expect(await refundReturn(id)).toMatchObject({ ok: true, refund: { status: "pending", source: "return", sourceId: String(id), approvedByName: "mario Person" } });
  expect(storefront.returnRefunds).toEqual([{ id, staffId: "mario", staffName: "mario Person" }]);
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "return.refund_started", target: expect.objectContaining({ id: String(id) }) }));
});

it("Staff ask a Manager first; once approved, the refund opens under the approving Manager's name", async () => {
  const id = await readyForRefund();
  await signIn("ana");
  expect(await refundReturn(id)).toMatchObject({ ok: false, reason: "Request approval with a reason." });
  const asked = await refundReturn(id, undefined, { reason: "Photo shows a broken seal" });
  expect(asked).toMatchObject({ ok: false, reason: "Waiting for approval", approvalId: expect.any(String) });
  expect(storefront.returnRefunds).toEqual([]);
  await signIn("mario");
  await decideApproval("Returns", (asked as { approvalId: string }).approvalId, "approve");
  await signIn("ana");
  expect(await refundReturn(id, undefined, { approvalId: (asked as { approvalId: string }).approvalId })).toMatchObject({ ok: true });
  expect(storefront.returnRefunds).toEqual([{ id, staffId: "ana", staffName: "mario Person" }]);
});

it("Refunded…: a Manager who sent the money by hand opens the refund, the IMS write-off and marks it Refunded in one step (2026-12-13)", async () => {
  const id = await readyForRefund();
  await signIn("mario");
  const proof = storage.readyEvidence("Returns", PNG, "mario");
  expect(await refundReturnByHand(id, { amount: "1,500.00", reference: "GC-778899", proof })).toMatchObject({ ok: true, refund: { status: "manual-done", manualReference: "GC-778899" } });
  expect(storefront.returnRefunds).toEqual([{ id, staffId: "mario", staffName: "mario Person" }]);
  expect(storefront.imsWriteOffs).toEqual([{ id, staffName: "mario Person" }]);
  expect(storefront.manualRefunds).toEqual([expect.objectContaining({ refundId: `ref_return_${id}`, amountInCentavos: 150000, reference: "GC-778899", recordedByName: "mario Person" })]);
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "refund.sent_by_hand", module: "Returns" }));
});

it("Refunded… refuses a missing reference or screenshot before opening anything", async () => {
  const id = await readyForRefund();
  await signIn("mario");
  expect(await refundReturnByHand(id, { amount: "1500", reference: "", proof: "x" })).toEqual({ ok: false, reason: "Enter the reference number, 4 to 100 characters." });
  expect(await refundReturnByHand(id, { amount: "1500", reference: "GC-778899", proof: "" })).toEqual({ ok: false, reason: "Attach a screenshot of the transfer." });
  expect(storefront.returnRefunds).toEqual([]);
  expect(storefront.manualRefunds).toEqual([]);
});

it("refuses a Return that is not ready for its refund", async () => {
  const id = await requested();
  await signIn("mario");
  expect(await refundReturn(id)).toMatchObject({ ok: false, reason: expect.stringContaining("not ready") });
  expect(storefront.returnRefunds).toEqual([]);
  void getApprovalRequests;
});

it("Staff's QA check records the label check and the cause for the Manager", async () => {
  const id = await requested();
  await signIn("ana");
  expect(await requestReturnDecision(id, { photoSupportsReason: true, note: "Seal torn", batchCodeMatches: true, expiryMatches: false, cause: "bogus" as never }))
    .toMatchObject({ ok: false, reason: expect.stringContaining("product fault or courier damage") });
  expect(await requestReturnDecision(id, { photoSupportsReason: true, note: "Box crushed in transit", batchCodeMatches: true, expiryMatches: true, cause: "courier-damage" })).toMatchObject({ ok: true });
  const [request] = await db.sql`select payload from crms.approval_requests where action = 'return.decide'`;
  expect(request.payload).toMatchObject({ batchCodeMatches: true, expiryMatches: true, cause: "courier-damage" });
});

it("courier damage: a Manager declines with the policy reason and a Ticket opens to help raise it with the courier", async () => {
  tickets.open.mockResolvedValueOnce({ ok: true, id: 42, emailed: null });
  const id = await requested();
  await db.sql`update orders set courier = 'Lalamove' where id = 1`.catch(() => undefined);
  await signIn("ana");
  expect(await declineAsCourierDamage(id)).toMatchObject({ ok: false, reason: "A Manager decides Returns." });
  await signIn("mario");
  const done = await declineAsCourierDamage(id);
  expect(done).toMatchObject({ ok: true, ticketId: 42 });
  const [r] = await db.sql`select status, decline_reason from order_returns where id = ${id}`;
  expect(r).toMatchObject({ status: "declined", decline_reason: COURIER_DAMAGE_REASON });
  const [, , actor, input] = tickets.open.mock.calls[0];
  expect(actor).toEqual({ id: "mario", name: "mario Person" });
  expect(input).toMatchObject({ customerId: "c1", orderId: 1, priority: "normal", subject: expect.stringContaining(`RMA-${id}`) });
  expect(input.description).toContain(COURIER_DAMAGE_REASON);
});

it("an approved refund of goods that do not come back opens the IMS Stock Write-Off, named after the approving Manager", async () => {
  const id = await readyForRefund();
  await signIn("mario");
  expect(await refundReturn(id)).toMatchObject({ ok: true });
  expect(storefront.imsWriteOffs).toEqual([{ id, staffName: "mario Person" }]);
  const [item] = await db.sql`select ims_write_off_state, ims_write_off_number from order_return_items where return_id = ${id}`;
  expect(item).toMatchObject({ ims_write_off_state: "sent", ims_write_off_number: "SWO-2026-0010" });
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "writeoff.requested", outcome: "success" }));
});

it("a write-off IMS refuses never undoes the refund; only a Manager retries it", async () => {
  const id = await readyForRefund();
  storefront.imsRefusal = "Lot UBE-999 is not in the shop Warehouse.";
  await signIn("mario");
  expect(await refundReturn(id)).toMatchObject({ ok: true });
  expect(storefront.returnRefunds).toHaveLength(1);
  const [failed] = await db.sql`select ims_write_off_state, ims_write_off_error from order_return_items where return_id = ${id}`;
  expect(failed).toEqual({ ims_write_off_state: "failed", ims_write_off_error: "Lot UBE-999 is not in the shop Warehouse." });
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "writeoff.requested", outcome: "failure" }));

  await signIn("ana");
  expect(await retryReturnWriteOff(id)).toEqual({ ok: false, reason: "Only a Manager can send the write-off to IMS." });
  storefront.imsRefusal = null;
  await signIn("mario");
  expect(await retryReturnWriteOff(id)).toMatchObject({ ok: true, items: [{ state: "sent", number: "SWO-2026-0010" }] });
  expect(storefront.returnRefunds).toHaveLength(1);
});

it("nobody in CREOMS changes a Customer's lot code (owner's decision, 2026-12-08)", async () => {
  const actions = await import("@/features/returns/lot-actions");
  expect("changeLotCode" in actions).toBe(false);
});

it("a declined Return never reaches IMS", async () => {
  const id = await requested();
  await db.sql`update order_returns set status = 'declined' where id = ${id}`;
  await signIn("mario");
  expect(await refundReturn(id)).toMatchObject({ ok: false });
  expect(storefront.imsWriteOffs).toEqual([]);
});
