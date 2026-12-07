import type postgres from "postgres";


/**
 * Portal Settings, Automatic checks (#528). Every flag-only rule has an on/off switch and, where it
 * has one, editable numbers. The defaults are today's behaviour, so nothing changes until an Admin
 * changes it. These rules only ever flag; none of them blocks.
 */
interface Field { min: number; max: number; default: number; label: string }
interface Rule { label: string; fields: Record<string, Field> }

const MAX = 9_007_199_254_740_991;
const count = (def: number, label: string): Field => ({ min: 1, max: 1000, default: def, label });
const days = (def: number, label: string): Field => ({ min: 1, max: 3650, default: def, label });
const minutes = (def: number, label: string): Field => ({ min: 5, max: 1440, default: def, label });

export const AUTOMATIC_CHECK_GROUPS: Record<string, { label: string; rules: Record<string, Rule> }> = {
  cod: {
    label: "Cash on Delivery rules",
    rules: {
      firstOrder: { label: "First order", fields: {} },
      firstOrderOverAmount: {
        label: "First order over an amount",
        fields: { amountInCentavos: { min: 0, max: MAX, default: 150_000, label: "Amount in centavos" } },
      },
      earlierRefusal: { label: "Phone refused an earlier Order", fields: {} },
      earlierFailedDelivery: { label: "Earlier failed delivery", fields: {} },
    },
  },
  returns: {
    label: "Returns rules",
    rules: {
      frequentReturns: { label: "Many Returns by one Customer", fields: { count: count(3, "Returns"), days: days(90, "Days") } },
      reusedPhoto: { label: "Photo already used on another Return", fields: {} },
    },
  },
  dashboard: {
    label: "Dashboard counts",
    rules: {
      returnSpike: { label: "Returns on one product", fields: { count: count(3, "Returns"), days: days(7, "Days") } },
      unresolvedFailedDeliveries: { label: "Unresolved failed deliveries", fields: { count: count(3, "Deliveries") } },
      unconfirmedOrders: {
        label: "Orders not confirmed in time",
        fields: { hours: { min: 1, max: 8760, default: 48, label: "Hours after placement" } },
      },
    },
  },
  approvals: {
    label: "Approvals",
    rules: {
      // #918: one reminder email to every Manager-level Role when nobody has decided a request in this many hours.
      waitingReminder: {
        label: "Approval still waiting",
        fields: { hours: { min: 1, max: 8760, default: 4, label: "Hours waiting" } },
      },
    },
  },
  delivery: {
    label: "Lalamove deliveries",
    rules: {
      // #920: the storefront's late check reads both. Late emails the Customer once (Delayed) and alerts the team.
      noPickup: { label: "No rider or pickup", fields: { minutes: minutes(30, "Minutes after booking") } },
      pastEta: { label: "Past the estimated arrival", fields: { minutes: minutes(30, "Minutes past the estimated arrival") } },
    },
  },
};

type Switch = { enabled: boolean };
export interface AutomaticChecks {
  cod: {
    firstOrder: Switch;
    firstOrderOverAmount: Switch & { amountInCentavos: number };
    earlierRefusal: Switch;
    earlierFailedDelivery: Switch;
  };
  returns: { frequentReturns: Switch & { count: number; days: number }; reusedPhoto: Switch };
  dashboard: {
    returnSpike: Switch & { count: number; days: number };
    unresolvedFailedDeliveries: Switch & { count: number };
    unconfirmedOrders: Switch & { hours: number };
  };
  approvals: { waitingReminder: Switch & { hours: number } };
  delivery: { noPickup: Switch & { minutes: number }; pastEta: Switch & { minutes: number } };
}

type Plain = Record<string, Record<string, Record<string, number | boolean>>>;
const groups = AUTOMATIC_CHECK_GROUPS;

/** Today's behaviour: every rule on, with the numbers the code has always used. */
export const DEFAULT_AUTOMATIC_CHECKS: AutomaticChecks = Object.fromEntries(
  Object.entries(groups).map(([g, group]) => [g, Object.fromEntries(
    Object.entries(group.rules).map(([r, rule]) => [r, {
      enabled: true,
      ...Object.fromEntries(Object.entries(rule.fields).map(([f, field]) => [f, field.default])),
    }]))]),
) as unknown as AutomaticChecks;

const validNumber = (field: Field, n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= field.min && (n as number) <= field.max;

/** Saved values laid over the defaults; anything unknown or invalid falls back to the default. */
export function resolveAutomaticChecks(stored: unknown): AutomaticChecks {
  const saved = (stored && typeof stored === "object" ? stored : {}) as Plain;
  const out = structuredClone(DEFAULT_AUTOMATIC_CHECKS) as unknown as Plain;
  for (const [g, group] of Object.entries(groups)) for (const [r, rule] of Object.entries(group.rules)) {
    const value = saved[g]?.[r];
    if (!value || typeof value !== "object") continue;
    if (typeof value.enabled === "boolean") out[g][r].enabled = value.enabled;
    for (const [f, field] of Object.entries(rule.fields)) if (validNumber(field, value[f])) out[g][r][f] = value[f] as number;
  }
  return out as unknown as AutomaticChecks;
}

export type ChecksResult = { ok: true; checks: AutomaticChecks } | { ok: false; reason: string };

/** The whole set must be sent; each rule needs its switch and every number in range. */
export function validateAutomaticChecks(input: unknown): ChecksResult {
  if (!input || typeof input !== "object") return { ok: false, reason: "Send the Automatic checks to save." };
  const given = input as Plain;
  const out: Plain = {};
  for (const [g, group] of Object.entries(groups)) {
    out[g] = {};
    for (const [r, rule] of Object.entries(group.rules)) {
      const value = given[g]?.[r];
      if (!value || typeof value !== "object") return { ok: false, reason: `${rule.label} is missing.` };
      if (typeof value.enabled !== "boolean") return { ok: false, reason: `${rule.label}: choose on or off.` };
      out[g][r] = { enabled: value.enabled };
      for (const [f, field] of Object.entries(rule.fields)) {
        if (!validNumber(field, value[f]))
          return { ok: false, reason: `${rule.label}: ${field.label} must be a whole number from ${field.min} to ${field.max}.` };
        out[g][r][f] = value[f] as number;
      }
    }
  }
  return { ok: true, checks: out as unknown as AutomaticChecks };
}

/**
 * What the evaluators read, from CREOMS's own database. The first-order amount lives in
 * `crms.cod_settings` (#351), the rest in `crms.automatic_checks`; one view of both. If the database
 * cannot be read the rules keep today's behaviour rather than go quiet.
 */
export async function loadAutomaticChecks(sql: postgres.Sql): Promise<AutomaticChecks> {
  // Read separately: a failure in one (say the migration is pending) must not hide the other.
  const settings = await sql<{ settings: unknown }[]>`select settings from crms.automatic_checks where singleton`
    .then(rows => rows[0]?.settings, error => { console.error("Automatic checks could not be read; using the defaults", error); return undefined; });
  const checks = resolveAutomaticChecks(settings);
  const amount = await sql<{ amount: string }[]>`select first_order_amount_in_centavos::text as amount from crms.cod_settings where singleton`
    .then(rows => rows[0]?.amount, error => { console.error("The Cash on Delivery amount could not be read; using the default", error); return undefined; });
  if (amount !== undefined) checks.cod.firstOrderOverAmount.amountInCentavos = Number(amount);
  return checks;
}
