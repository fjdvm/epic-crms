import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { changeCartLimit, loadCartLimit } from "@/features/management/cart-limit";
import { parseCartLimit } from "@/features/management/cart-limit-format";
import { startTestDatabase, type TestDatabase } from "./ticket-database";
import { expectOnlyFailureEvents } from "./settings-audit-helpers";

describe("parseCartLimit", () => {
  it.each([["10", 10], [" 12 ", 12], [1, 1], ["99", 99]])("accepts %j", (input, limit) => {
    expect(parseCartLimit(input)).toEqual({ ok: true, limit });
  });
  it.each(["", "  ", "abc", "-5", "1.5", "0", "100", "1234", null, undefined, {}])("refuses %j in plain words", (input) => {
    const r = parseCartLimit(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/[A-Za-z]/);
  });
});

describe("changeCartLimit", () => {
  let db: TestDatabase;
  const audit = vi.fn(async () => {});
  beforeAll(async () => {
    db = await startTestDatabase();
    await db.sql`create schema crms`;
    await db.sql.unsafe(readFileSync("docs/db/crms-delivery-settings.sql", "utf8"));
    await db.sql.unsafe(readFileSync("docs/db/crms-payment-window.sql", "utf8"));
    await db.sql.unsafe(readFileSync("docs/db/crms-cart-limit.sql", "utf8"));
    await db.sql.unsafe(readFileSync("docs/db/crms-cart-limit.sql", "utf8")); // safe to re-run
  }, 60_000);
  afterAll(async () => { await db.close(); });
  beforeEach(async () => {
    audit.mockClear();
    await db.sql`update crms.delivery_settings set cart_line_quantity_limit = 10, payment_window_hours = 24`;
  });

  it("defaults to 10, the storefront's old fixed cap", async () => {
    expect(await loadCartLimit(db.sql)).toBe(10);
  });

  it("the column refuses a limit outside 1 to 99", async () => {
    await expect(db.sql`update crms.delivery_settings set cart_line_quantity_limit = 100`).rejects.toThrow();
    await expect(db.sql`update crms.delivery_settings set cart_line_quantity_limit = 0`).rejects.toThrow();
  });

  it("leaves the payment window alone when the limit changes", async () => {
    await changeCartLimit(db.sql, audit, { id: "m", name: "Mario", role: "CEO" }, "5");
    const [row] = await db.sql`select payment_window_hours as h from crms.delivery_settings where singleton`;
    expect(row.h).toBe(24);
  });

  it.each(["Staff/Employee", "Auditor"])("refuses %s on the server and writes nothing", async (role) => {
    const r = await changeCartLimit(db.sql, audit, { id: "x", name: "X", role }, "5");
    expect(r).toEqual({ ok: false, reason: "Only a Manager can change the cart limit." });
    expect(await loadCartLimit(db.sql)).toBe(10);
    expectOnlyFailureEvents(audit);
  });

  it("refuses an invalid limit without saving", async () => {
    const r = await changeCartLimit(db.sql, audit, { id: "m", name: "Mario", role: "CRMS Manager" }, "0");
    expect(r.ok).toBe(false);
    expect(await loadCartLimit(db.sql)).toBe(10);
    expectOnlyFailureEvents(audit);
  });

  it.each(["CRMS Manager", "CEO", "Admin"])("saves for %s and audits old and new value under their name", async (role) => {
    const r = await changeCartLimit(db.sql, audit, { id: "m", name: "Mario", role }, "24");
    expect(r).toEqual({ ok: true, limit: 24 });
    expect(await loadCartLimit(db.sql)).toBe(24);
    expect(audit).toHaveBeenCalledTimes(1);
    const event = (audit.mock.calls[0] as unknown as [import("@/lib/audit-trail").AuditEvent])[0];
    expect(event).toMatchObject({
      action: "cart_limit.changed", outcome: "success", actor: { id: "m", display_name: "Mario" },
      target: { id: "cart-limit", display_name: "Cart limit" }, metadata: { previous: 10, next: 24 },
    });
    expect(event.description).toBe("Mario changed the cart limit from 10 of each item to 24 of each item.");
  });
});
