import type postgres from "postgres";
import { DEFAULT_AUTOMATIC_CHECKS, loadAutomaticChecks, type AutomaticChecks } from "@/features/settings/automatic-checks";
import type { Staff } from "@/lib/portal/client";
import { shopRole } from "@/lib/portal/roles";
import { RETURNS_MODULE, FULFILMENT_MODULE, ORDERS_MODULE, PAYMENTS_MODULE } from "@/lib/portal/config";

/** The thresholds are Admin settings (Automatic checks); these are the defaults, which are today's behaviour. */
export const RETURN_SPIKE_COUNT = DEFAULT_AUTOMATIC_CHECKS.dashboard.returnSpike.count;
export const RETURN_SPIKE_DAYS = DEFAULT_AUTOMATIC_CHECKS.dashboard.returnSpike.days;
export const FAILED_DELIVERY_COUNT = DEFAULT_AUTOMATIC_CHECKS.dashboard.unresolvedFailedDeliveries.count;
export const UNUSUAL_ACTIVITY_CARD_LIMIT = 5;
const HOUR = 3_600_000;
/** Fixed in code (epic-crms#914): a cancel request a Manager has not decided after 4 hours, a refund "On its way" after 24. */
export const CANCEL_REQUEST_WAIT_HOURS = 4;
export const REFUND_ON_ITS_WAY_HOURS = 24;

/**
 * Payments has no proof card since manual payment proofs were retired (#826); its one card is the stale refund. Orders and
 * Payments cards are Manager-only: only a Manager decides a cancel request or checks a refund with Xendit.
 */
export const UNUSUAL_ACTIVITY_MODULES = [RETURNS_MODULE, FULFILMENT_MODULE, ORDERS_MODULE, PAYMENTS_MODULE];
const MANAGER_MODULES = [ORDERS_MODULE, PAYMENTS_MODULE];
type Numbers = Record<string, number>;
export interface UnusualActivityCard {
  key: string;
  module: string;
  rule: string;
  numbers: Numbers;
  /** Ratio to the rule boundary; larger means more urgent. Ties use the stable key. */
  urgency: number;
  links: { label: string; href: string }[];
  /** Kept AI "why" and "what to do" (#484); absent until made, or when the model was unavailable. */
  explanation?: { why: string | null; whatToDo: string | null };
}
type Dependencies = { source: postgres.Sql; crms: postgres.Sql };
export interface UnusualActivity { cards: UnusualActivityCard[]; unavailable: string[] }

/**
 * Staff and Manager-level Roles see the same Returns and Fulfilment cards, by Module (Staff since 2026-11-30); the Orders
 * and Payments cards only Manager-level Roles (epic-crms#914); unknown Roles see none.
 */
function visibleModules(staff: Staff, modules: readonly string[]) {
  const role = shopRole(staff.role);
  if (role === null) return [];
  return UNUSUAL_ACTIVITY_MODULES.filter(m => modules.includes(m) && (role === "manager" || !MANAGER_MODULES.includes(m)));
}

type Dashboard = AutomaticChecks["dashboard"];

async function returnCards(sql: postgres.Sql, now: Date, rules: Dashboard): Promise<UnusualActivityCard[]> {
  const { count: spikeCount, days: spikeDays } = rules.returnSpike;
  if (!rules.returnSpike.enabled) return [];
  // Product names are the immutable snapshot identity available on Return items; sizes count together.
  const rows = await sql<{ product_name: string; return_id: number }[]>`
    select distinct i.product_name, r.id as return_id
    from public.order_returns r join public.order_return_items i on i.return_id = r.id
    where r.requested_at > ${new Date(+now - spikeDays * 24 * HOUR)} and r.requested_at <= ${now}
      and r.status not in ('declined', 'cancelled') order by i.product_name, r.id`;
  const products = new Map<string, number[]>();
  for (const row of rows) products.set(row.product_name, [...(products.get(row.product_name) ?? []), row.return_id]);
  return [...products].flatMap(([product, ids]) => ids.length < spikeCount ? [] : [{
    key: `return-spike:${product}`, module: RETURNS_MODULE,
    rule: `At least ${spikeCount} Returns for ${product} in the last ${spikeDays} days`,
    numbers: { count: ids.length, days: spikeDays }, urgency: ids.length / spikeCount,
    links: ids.map(id => ({ label: `Return #${id}`, href: `/refund-requests/${id}` })),
  }]);
}

async function deliveryCards(sql: postgres.Sql, rules: Dashboard): Promise<UnusualActivityCard[]> {
  const { count: limit, enabled } = rules.unresolvedFailedDeliveries;
  if (!enabled) return [];
  const rows = await sql<{ order_id: number }[]>`
    select distinct f.order_id from public.failed_deliveries f join public.orders o on o.id = f.order_id
    where f.rebooked_at is null and f.disposition is null and o.status = 'dispatched'
      and o.fulfillment_method = 'delivery' order by f.order_id`;
  return rows.length < limit ? [] : [{
    key: "failed-deliveries", module: FULFILMENT_MODULE,
    rule: `At least ${limit} unresolved Failed deliveries, however long ago they happened`,
    numbers: { count: rows.length }, urgency: rows.length / limit,
    links: rows.map(r => ({ label: `Order #${r.order_id}`, href: `/orders/${r.order_id}/failed-delivery` })),
  }];
}

/**
 * Customer cancel requests no Manager has decided for more than 4 hours (epic-crms#914): a To ship request, or a
 * cancellation of a dispatched Order (a failed delivery's included) still waiting for its approval.
 */
async function cancelRequestCards(sql: postgres.Sql, now: Date): Promise<UnusualActivityCard[]> {
  const before = new Date(+now - CANCEL_REQUEST_WAIT_HOURS * HOUR);
  const rows = await sql<{ order_id: number }[]>`
    select order_id from public.order_cancel_requests where status = 'waiting' and created_at <= ${before}
    union
    select order_id from public.order_cancellations where approval_status = 'waiting-manager' and status <> 'cancelled' and created_at <= ${before}
    order by order_id`;
  return rows.length === 0 ? [] : [{
    key: "cancel-requests-waiting", module: ORDERS_MODULE,
    rule: `Cancel requests waiting more than ${CANCEL_REQUEST_WAIT_HOURS} hours for a Manager`,
    numbers: { count: rows.length }, urgency: rows.length,
    links: rows.map(r => ({ label: `Order #${r.order_id}`, href: `/orders/${r.order_id}` })),
  }];
}

/**
 * Refunds "On its way" (pending with Xendit) for more than 24 hours since they last moved (epic-crms#914). Each links to
 * the Refund tab of Transactions, where a Manager presses Check with Xendit. The storefront owns the table.
 */
async function staleRefundCards(sql: postgres.Sql, now: Date): Promise<UnusualActivityCard[]> {
  const [{ present }] = await sql<{ present: boolean }[]>`select to_regclass(${"public.order_refunds"}) is not null as present`;
  if (!present) return [];
  const rows = await sql<{ order_id: number }[]>`
    select distinct order_id from public.order_refunds
    where status = 'pending' and updated_at <= ${new Date(+now - REFUND_ON_ITS_WAY_HOURS * HOUR)} order by order_id`;
  return rows.length === 0 ? [] : [{
    key: "refunds-on-their-way", module: PAYMENTS_MODULE,
    rule: `Refunds On its way for more than ${REFUND_ON_ITS_WAY_HOURS} hours: check them with Xendit`,
    numbers: { count: rows.length }, urgency: rows.length,
    links: rows.map(r => ({ label: `Check Order #${r.order_id}'s refund with Xendit`, href: "/transactions?tab=refund&period=all" })),
  }];
}

/** A larger observed number is worse. Recovery or identical numbers never clears a dismissal. */
export function worsened(current: Numbers, dismissed: Numbers) {
  return Object.entries(current).some(([key, value]) => value > (dismissed[key] ?? value));
}

async function compute(deps: Dependencies, staff: Staff, modules: readonly string[], now: Date) {
  return detectUnusualActivity(deps, visibleModules(staff, modules), now);
}

/**
 * The fixed rules for the given Modules, with no viewer and no AI: the Dashboard reads them for a person, and the
 * Unusual activity cron (#921) for everyone. A Module whose read fails is listed as unavailable.
 */
export async function detectUnusualActivity({ source, crms }: Dependencies, held: readonly string[] = UNUSUAL_ACTIVITY_MODULES, now = new Date()): Promise<UnusualActivity> {
  const rules = (await loadAutomaticChecks(crms)).dashboard;
  const readers = [
    { module: RETURNS_MODULE, read: () => returnCards(source, now, rules) },
    { module: FULFILMENT_MODULE, read: () => deliveryCards(source, rules) },
    { module: ORDERS_MODULE, read: () => cancelRequestCards(source, now) },
    { module: PAYMENTS_MODULE, read: () => staleRefundCards(source, now) },
  ].filter(r => held.includes(r.module));
  const results = await Promise.all(readers.map(async r => {
    try { return { cards: await r.read(), unavailable: [] as string[] }; }
    catch { return { cards: [], unavailable: [r.module] }; }
  }));
  return { cards: results.flatMap(r => r.cards), unavailable: results.flatMap(r => r.unavailable) };
}

/** Called on Dashboard open, user refresh, or a data-change/reconnect event; no timer or AI. */
export async function loadUnusualActivity(deps: Dependencies, staff: Staff, modules: readonly string[], now = new Date()): Promise<UnusualActivity> {
  const result = await compute(deps, staff, modules, now);
  if (!result.cards.length) return result;
  try {
    const dismissals = await deps.crms<{ alert_key: string; numbers: Numbers }[]>`
      select alert_key, numbers from crms.unusual_activity_dismissals where staff_id = ${staff.id}`;
    const dismissed = new Map(dismissals.map(d => [d.alert_key, d.numbers]));
    return { ...result, cards: result.cards.filter(c => !dismissed.has(c.key) || worsened(c.numbers, dismissed.get(c.key)!))
      .sort((a, b) => b.urgency - a.urgency || a.key.localeCompare(b.key)).slice(0, UNUSUAL_ACTIVITY_CARD_LIMIT) };
  } catch {
    return { cards: [], unavailable: [...new Set([...result.unavailable, ...visibleModules(staff, modules)])] };
  }
}

/** Snapshot is what the person saw, never arbitrary client numbers. A changed alert must be reviewed again. */
export async function dismissUnusualActivity(deps: Dependencies, staff: Staff, modules: readonly string[], key: string, numbers: Numbers, now = new Date()) {
  if (shopRole(staff.role) === null) return { ok: false, reason: "Your Role can only view Unusual activity." } as const;
  try {
    const card = (await compute(deps, staff, modules, now)).cards.find(c => c.key === key);
    if (!card || Object.keys(numbers).length !== Object.keys(card.numbers).length ||
      Object.entries(card.numbers).some(([k, n]) => numbers[k] !== n))
      return { ok: false, reason: "This Unusual activity card changed or is no longer available. Refresh the Dashboard." } as const;
    await deps.crms`insert into crms.unusual_activity_dismissals (staff_id, alert_key, numbers)
      values (${staff.id}, ${key}, ${deps.crms.json(card.numbers)})
      on conflict (staff_id, alert_key) do update set numbers = (
        select jsonb_object_agg(n.key, greatest((n.value #>> '{}')::numeric,
          coalesce((crms.unusual_activity_dismissals.numbers ->> n.key)::numeric, 0)))
        from jsonb_each(excluded.numbers) as n(key, value)
      ), dismissed_at = now()`;
    return { ok: true } as const;
  } catch {
    return { ok: false, reason: "Could not dismiss this Unusual activity card. Please try again." } as const;
  }
}
