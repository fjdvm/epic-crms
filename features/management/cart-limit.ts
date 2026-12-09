import type postgres from "postgres";

import { recordAudit, staffAuditActor, type AuditTrail } from "@/lib/audit-trail";
import { MANAGEMENT_MODULE } from "@/lib/portal/config";
import { canManage } from "@/lib/portal/roles";

import { fingerprint, minuteOf, withFailureAudit, type SettingSpec } from "./settings-audit";
import { parseCartLimit, unitsText, type CartLimitResult } from "./cart-limit-format";

/** The saved cart limit (most of one item per Cart), or null when the setting cannot be read. */
export async function loadCartLimit(sql: postgres.Sql): Promise<number | null> {
  const [row] = await sql<{ value: number }[]>`select cart_line_quantity_limit as value from crms.delivery_settings where singleton`;
  return row ? Number(row.value) : null;
}

type Staff = { id: string; name: string; role: string };

const TARGET = { type: "setting", id: "cart-limit", display_name: "Cart limit" };
const SPEC: SettingSpec = { module: MANAGEMENT_MODULE, action: "cart_limit.changed", what: "change the cart limit", target: TARGET };

/** Manager only, checked here and not only on the page. The storefront reads it fresh; audited with the old and new value; a refusal is audited too. */
export function changeCartLimit(sql: postgres.Sql, audit: AuditTrail, staff: Staff, input: unknown): Promise<CartLimitResult> {
  return withFailureAudit(audit, staff, SPEC, () => save(sql, audit, staff, input));
}

async function save(sql: postgres.Sql, audit: AuditTrail, staff: Staff, input: unknown): Promise<CartLimitResult> {
  if (!canManage(staff)) return { ok: false, reason: "Only a Manager can change the cart limit." };
  const valid = parseCartLimit(input);
  if (!valid.ok) return valid;
  const next = valid.limit;

  const previous = await sql.begin(async (tx) => {
    const [row] = await tx<{ value: number }[]>`select cart_line_quantity_limit as value from crms.delivery_settings where singleton for update`;
    await tx`insert into crms.delivery_settings (singleton, cart_line_quantity_limit) values (true, ${next})
      on conflict (singleton) do update set cart_line_quantity_limit = excluded.cart_line_quantity_limit`;
    return row ? Number(row.value) : null;
  });

  await recordAudit(audit, {
    module: MANAGEMENT_MODULE, action: "cart_limit.changed", outcome: "success", actor: staffAuditActor(staff), target: TARGET,
    description: `${staff.name} changed the cart limit from ${previous === null ? "an unknown limit" : unitsText(previous)} to ${unitsText(next)}.`,
    occurred_at: new Date().toISOString(), metadata: { previous, next }, operationId: `cart-limit:${staff.id}:${fingerprint(next)}:${minuteOf(new Date())}`,
  });
  return { ok: true, limit: next };
}
