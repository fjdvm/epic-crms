import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { XenditLedger, XenditTransaction } from "@/lib/storefront";
import {
  loadLastSync, loadSavedLine, loadSavedXendit, savedPaymentLineId, saveXenditSync, syncIsStale, XENDIT_SYNC_BALANCE_ONLY, XENDIT_SYNC_FAILED, XENDIT_SYNC_PAYMENTS_UNLISTED, XENDIT_SYNC_MANAGER_ONLY,
} from "@/features/orders/xendit-log";

import { startTestDatabase, type TestDatabase } from "./ticket-database";

let db: TestDatabase;
const staff = { id: "u1", name: "Mario Cruz", role: "CREOMS Manager" };
const mocks = vi.hoisted(() => ({ staff: { id: "u1", name: "Mario Cruz", role: "CREOMS Manager" }, read: vi.fn(), sql: { current: null as unknown } }));

vi.mock("@/lib/portal/staff", () => ({ requireModule: vi.fn(async () => mocks.staff) }));
vi.mock("@/lib/storefront", () => ({ readXenditLedger: mocks.read }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase: () => mocks.sql.current }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const line = (over: Partial<XenditTransaction> = {}): XenditTransaction => ({
  id: "txn_1", type: "TOPUP", status: "SUCCESSFUL", amountInCentavos: 1_000_000, channelCode: null, channelCategory: null,
  referenceId: "topupactivity-1", createdAt: new Date("2026-12-07T03:00:00Z"), ...over,
});
const ledger = (transactions: XenditTransaction[], over: Partial<XenditLedger> = {}): XenditLedger =>
  ({ transactions, truncated: false, balanceInCentavos: 5_000_000, testMode: true, ...over });

beforeAll(async () => {
  db = await startTestDatabase();
  mocks.sql.current = db.sql;
  await db.sql`create schema crms`;
  // Safe to re-run.
  await db.sql.unsafe(readFileSync("docs/db/crms-xendit-log.sql", "utf8"));
  await db.sql.unsafe(readFileSync("docs/db/crms-xendit-log.sql", "utf8"));
}, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.sql`truncate crms.xendit_transactions, crms.xendit_sync`;
  mocks.read.mockReset();
  mocks.staff = { ...staff };
});

describe("the shop's saved copy of Xendit", () => {
  it("saves lines and the balance, and a later sync updates a line's status without duplicating it", async () => {
    await saveXenditSync(db.sql, ledger([line(), line({ id: "txn_2", type: "REFUND", status: "PENDING", createdAt: new Date("2026-12-07T05:00:00Z") })]), staff, new Date("2026-12-07T06:00:00Z"));
    await saveXenditSync(db.sql, ledger([line({ id: "txn_2", type: "REFUND", status: "SUCCEEDED", createdAt: new Date("2026-12-07T05:00:00Z") })], { balanceInCentavos: 4_000_000 }), staff, new Date("2026-12-08T01:00:00Z"));

    const saved = await loadSavedXendit(db.sql);
    expect(saved.map((t) => [t.id, t.status])).toEqual([["txn_2", "SUCCEEDED"], ["txn_1", "SUCCESSFUL"]]);
    expect(saved[1]).toEqual(line());
    expect(await loadLastSync(db.sql)).toEqual({
      balanceInCentavos: 4_000_000, testMode: true, truncated: false, syncedAt: new Date("2026-12-08T01:00:00Z"), syncedByName: "Mario Cruz",
      linesSyncedAt: new Date("2026-12-08T01:00:00Z"),
    });
  });

  it("reads only the period's lines, and one line by id", async () => {
    await saveXenditSync(db.sql, ledger([line(), line({ id: "txn_old", createdAt: new Date("2026-10-01T00:00:00Z") })]), staff);
    expect((await loadSavedXendit(db.sql, { from: new Date("2026-12-01T00:00:00Z"), to: new Date("2026-12-08T00:00:00Z") })).map((t) => t.id)).toEqual(["txn_1"]);
    expect((await loadSavedLine(db.sql, "txn_old"))?.createdAt).toEqual(new Date("2026-10-01T00:00:00Z"));
    expect(await loadSavedLine(db.sql, "txn_missing")).toBeNull();
  });

  it("finds the saved Xendit payment line for an Order, for its online payment's page", async () => {
    await saveXenditSync(db.sql, ledger([
      line({ id: "txn_pay", type: "PAYMENT", referenceId: "order-5647" }),
      line({ id: "txn_refund", type: "REFUND", referenceId: "order-5647" }),
    ]), staff);
    expect(await savedPaymentLineId(db.sql, 5647)).toBe("txn_pay");
    expect(await savedPaymentLineId(db.sql, 5648)).toBeNull();
  });

  it("has no last sync before the first, and counts a sync over a day old as stale", async () => {
    expect(await loadLastSync(db.sql)).toBeNull();
    const now = new Date("2026-12-08T12:00:00Z");
    expect(syncIsStale(null, now)).toBe(true);
    expect(syncIsStale({ linesSyncedAt: new Date("2026-12-08T00:00:00Z") }, now)).toBe(false);
    expect(syncIsStale({ linesSyncedAt: new Date("2026-12-07T11:00:00Z") }, now)).toBe(true);
    // Only the balance was synced: the lines still need a sync.
    expect(syncIsStale({ linesSyncedAt: null }, now)).toBe(true);
  });
});

describe("Sync with Xendit", () => {
  it("refuses Staff without reaching Xendit", async () => {
    mocks.staff = { ...staff, role: "Staff" };
    const { syncWithXendit } = await import("@/features/orders/xendit-sync-actions");
    expect(await syncWithXendit("7-days")).toEqual({ ok: false, reason: XENDIT_SYNC_MANAGER_ONLY });
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("saves what Xendit answered for the period, under the Manager's name", async () => {
    mocks.read.mockResolvedValue({ ok: true, ledger: ledger([line()]) });
    const { syncWithXendit } = await import("@/features/orders/xendit-sync-actions");
    expect(await syncWithXendit("30-days")).toEqual({ ok: true, message: "Synced 1 Xendit line and the balance." });
    expect(mocks.read).toHaveBeenCalledWith({ from: expect.any(Date), to: expect.any(Date) });
    expect((await loadSavedXendit(db.sql)).map((t) => t.id)).toEqual(["txn_1"]);
    expect((await loadLastSync(db.sql))?.syncedByName).toBe("Mario Cruz");
  });

  it("keeps the saved copy and says why when Xendit cannot be reached", async () => {
    await saveXenditSync(db.sql, ledger([line()]), staff, new Date("2026-12-07T06:00:00Z"));
    mocks.read.mockResolvedValue({ ok: false, failure: "unreachable" });
    const { syncWithXendit } = await import("@/features/orders/xendit-sync-actions");
    expect(await syncWithXendit("7-days")).toEqual({ ok: false, reason: XENDIT_SYNC_FAILED.unreachable });
    expect((await loadSavedXendit(db.sql)).map((t) => t.id)).toEqual(["txn_1"]);
    expect((await loadLastSync(db.sql))?.syncedAt).toEqual(new Date("2026-12-07T06:00:00Z"));
  });

  it("tells a rate limit from a refused key and from an error on Xendit's side", async () => {
    const { syncWithXendit } = await import("@/features/orders/xendit-sync-actions");
    mocks.read.mockResolvedValue({ ok: false, failure: "rate-limited" });
    expect(await syncWithXendit("7-days")).toEqual({ ok: false, reason: expect.stringContaining("limiting requests") });
    mocks.read.mockResolvedValue({ ok: false, failure: "key-refused" });
    expect(await syncWithXendit("7-days")).toEqual({ ok: false, reason: expect.stringContaining("refused the storefront's key") });
    mocks.read.mockResolvedValue({ ok: false, failure: "xendit-error" });
    expect(await syncWithXendit("7-days")).toEqual({ ok: false, reason: expect.stringContaining("error on its side") });
  });

  it("keeps Xendit's balance when only the transaction list fails, and still counts the lines as not synced", async () => {
    await saveXenditSync(db.sql, ledger([line()], { balanceInCentavos: 1_000 }), staff, new Date("2026-12-07T06:00:00Z"));
    mocks.read.mockResolvedValue({ ok: false, failure: "xendit-error", balance: { balanceInCentavos: 100_311_606, testMode: true } });
    const { syncWithXendit } = await import("@/features/orders/xendit-sync-actions");
    expect(await syncWithXendit("30-days")).toEqual({ ok: true, partial: true, message: XENDIT_SYNC_BALANCE_ONLY });
    const sync = await loadLastSync(db.sql);
    expect(sync?.balanceInCentavos).toBe(100_311_606);
    expect(sync?.syncedAt.getTime()).toBeGreaterThan(new Date("2026-12-07T06:00:00Z").getTime());
    // The lines and when they were listed are untouched.
    expect(sync?.linesSyncedAt).toEqual(new Date("2026-12-07T06:00:00Z"));
    expect((await loadSavedXendit(db.sql)).map((t) => t.id)).toEqual(["txn_1"]);
  });

  it("saves the balance alone before any list has ever succeeded", async () => {
    mocks.read.mockResolvedValue({ ok: false, failure: "xendit-error", balance: { balanceInCentavos: 5_000, testMode: true } });
    const { syncWithXendit } = await import("@/features/orders/xendit-sync-actions");
    expect(await syncWithXendit("7-days")).toMatchObject({ ok: true, partial: true });
    expect(await loadLastSync(db.sql)).toMatchObject({ balanceInCentavos: 5_000, linesSyncedAt: null });
  });

  it("saves the other lines and the balance when Xendit could not list its payments, and says so", async () => {
    mocks.read.mockResolvedValue({ ok: true, ledger: ledger([line(), line({ id: "txn_2", type: "REFUND" })], { paymentsUnlisted: true }) });
    const { syncWithXendit } = await import("@/features/orders/xendit-sync-actions");
    expect(await syncWithXendit("30-days")).toEqual({
      ok: true, partial: true, message: `Synced 2 Xendit lines and the balance. ${XENDIT_SYNC_PAYMENTS_UNLISTED}`,
    });
    expect((await loadSavedXendit(db.sql)).map((t) => t.id).sort()).toEqual(["txn_1", "txn_2"]);
    const sync = await loadLastSync(db.sql);
    expect(sync?.balanceInCentavos).toBe(5_000_000);
    // The lines count as synced, so the page stops saying top-ups and payouts are not synced yet.
    expect(sync?.linesSyncedAt).not.toBeNull();
  });

  it("says when Xendit had more lines than one sync saves", async () => {
    mocks.read.mockResolvedValue({ ok: true, ledger: ledger([line()], { truncated: true }) });
    const { syncWithXendit } = await import("@/features/orders/xendit-sync-actions");
    expect(await syncWithXendit("all")).toMatchObject({ ok: true, message: expect.stringContaining("newest 500") });
  });
});

it("the Transactions page never reads Xendit's list itself: only Sync with Xendit does", () => {
  const page = readFileSync("app/(app)/transactions/page.tsx", "utf8");
  expect(page).not.toContain("readXenditLedger");
  expect(page).toContain("loadSavedXendit");
});
