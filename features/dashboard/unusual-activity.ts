import type postgres from "postgres";
import { DEFAULT_AUTOMATIC_CHECKS, loadAutomaticChecks, type AutomaticChecks } from "@/features/settings/automatic-checks";
import type { Staff } from "@/lib/portal/client";
import { shopRole } from "@/lib/portal/roles";
import { RETURNS_MODULE, FULFILMENT_MODULE } from "@/lib/portal/config";

/** The thresholds are Admin settings (Automatic checks); these are the defaults, which are today's behaviour. */
export const RETURN_SPIKE_COUNT = DEFAULT_AUTOMATIC_CHECKS.dashboard.returnSpike.count;
export const RETURN_SPIKE_DAYS = DEFAULT_AUTOMATIC_CHECKS.dashboard.returnSpike.days;
export const FAILED_DELIVERY_COUNT = DEFAULT_AUTOMATIC_CHECKS.dashboard.unresolvedFailedDeliveries.count;
export const UNUSUAL_ACTIVITY_CARD_LIMIT = 5;
const HOUR = 3_600_000;

/** Payments has no card since manual payment proofs were retired (#826). */
export const UNUSUAL_ACTIVITY_MODULES = [RETURNS_MODULE, FULFILMENT_MODULE];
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

/** Staff and Manager-level Roles see the same cards, by Module (Staff since 2026-11-30); unknown Roles see none. */
function visibleModules(staff: Staff, modules: readonly string[]) {
  return shopRole(staff.role) !== null ? UNUSUAL_ACTIVITY_MODULES.filter(m => modules.includes(m)) : [];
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

/** A larger observed number is worse. Recovery or identical numbers never clears a dismissal. */
function worsened(current: Numbers, dismissed: Numbers) {
  return Object.entries(current).some(([key, value]) => value > (dismissed[key] ?? value));
}

async function compute({ source, crms }: Dependencies, staff: Staff, modules: readonly string[], now: Date) {
  const held = visibleModules(staff, modules);
  const rules = (await loadAutomaticChecks(crms)).dashboard;
  const readers = [
    { module: RETURNS_MODULE, read: () => returnCards(source, now, rules) },
    { module: FULFILMENT_MODULE, read: () => deliveryCards(source, rules) },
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
