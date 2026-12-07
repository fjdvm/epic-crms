import type postgres from "postgres";

import {
  CANCEL_REQUEST_WAIT_HOURS, detectUnusualActivity, REFUND_ON_ITS_WAY_HOURS, UNUSUAL_ACTIVITY_MODULES, worsened,
  type UnusualActivityCard,
} from "@/features/dashboard/unusual-activity";
import { FULFILMENT_MODULE, ORDERS_MODULE, PAYMENTS_MODULE, RETURNS_MODULE } from "@/lib/portal/config";

import { DEFAULT_SCHEMA, schemaIdent, type SyncResult, type UnusualActivityDetail } from "./notifications";

/** Where each card's alert leads: the list its Module works from, so anyone holding that Module can act on it. */
const HREF: Record<string, string> = {
  [RETURNS_MODULE]: "/refund-requests",
  [FULFILMENT_MODULE]: "/delivery",
  [ORDERS_MODULE]: "/orders",
  [PAYMENTS_MODULE]: "/transactions?tab=refund&period=all",
};
/** At most this many Return or Order numbers are named in an alert. */
const ITEMS_LIMIT = 10;

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** The card's short name (stored as the alert's display name, so the email title reads "Unusual activity: …"). */
function cardName(card: UnusualActivityCard): string {
  if (card.key.startsWith("return-spike:")) return `Returns of ${card.key.slice("return-spike:".length)}`;
  if (card.key === "failed-deliveries") return "Failed deliveries";
  if (card.key === "cancel-requests-waiting") return "Cancel requests waiting";
  if (card.key === "refunds-on-their-way") return "Refunds On its way";
  return "Unusual activity";
}

/** The fixed rule with today's numbers, never AI text. */
function cardSummary(card: UnusualActivityCard): string {
  const count = card.numbers.count ?? 0;
  if (card.key.startsWith("return-spike:")) {
    return `${count} Returns for ${card.key.slice("return-spike:".length)} in the last ${card.numbers.days} days`;
  }
  if (card.key === "failed-deliveries") return `${count} Failed ${plural(count, "delivery is", "deliveries are")} still unresolved`;
  if (card.key === "cancel-requests-waiting") {
    return `${count} cancel ${plural(count, "request has", "requests have")} waited more than ${CANCEL_REQUEST_WAIT_HOURS} hours for a Manager`;
  }
  if (card.key === "refunds-on-their-way") {
    return `${count} ${plural(count, "refund has", "refunds have")} been On its way for more than ${REFUND_ON_ITS_WAY_HOURS} hours: check them with Xendit`;
  }
  return card.rule;
}

/** The alert's detail: the card, its Module, the numbers' summary, the link and the Return or Order numbers it names. */
export function unusualActivityDetail(card: UnusualActivityCard): UnusualActivityDetail {
  const items = card.links.map((l) => /(Return|Order) #\d+/.exec(l.label)?.[0]).filter((ref): ref is string => !!ref);
  return {
    card: card.key, module: card.module, summary: cardSummary(card), href: HREF[card.module] ?? "/dashboard",
    items: [...new Set(items)].slice(0, ITEMS_LIMIT),
  };
}

/**
 * Unusual activity alerts (#921), run by the Unusual activity cron every 15 minutes (a server schedule, not UI polling).
 * Runs the Dashboard's fixed rules with no AI step, and raises one alert per card: when the card is new, and again only
 * when its numbers get worse than the worst already alerted (the rule that brings a dismissed card back). A card that is
 * no longer showing is forgotten, so if it comes back it alerts as new; a Module whose read failed keeps its cards.
 * The alert goes to everyone holding the card's Module (Orders and Payments cards to Manager-level Roles only) and is
 * emailed under "Unusual activity".
 */
export async function syncUnusualActivityAlerts(
  writer: postgres.Sql,
  reader: postgres.Sql,
  now = new Date(),
  schema: string = DEFAULT_SCHEMA,
): Promise<SyncResult & { unavailable: string[] }> {
  const s = schemaIdent(writer, schema);
  const { cards, unavailable } = await detectUnusualActivity({ source: reader, crms: writer }, UNUSUAL_ACTIVITY_MODULES, now);
  const checked = UNUSUAL_ACTIVITY_MODULES.filter((m) => !unavailable.includes(m));

  return writer.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`${schema}.unusual-activity-alerts`}))`;
    await tx`delete from ${s}.unusual_activity_alerts
      where module = any(${checked}::text[]) and alert_key <> all(${cards.map((c) => c.key)}::text[])`;
    const stored = new Map((await tx<{ alert_key: string; numbers: Record<string, number> }[]>`
      select alert_key, numbers from ${s}.unusual_activity_alerts`).map((r) => [r.alert_key, r.numbers]));

    let created = 0;
    for (const card of cards) {
      const worst = stored.get(card.key);
      if (worst && !worsened(card.numbers, worst)) continue;
      const numbers = Object.fromEntries(Object.entries(card.numbers).map(([k, v]) => [k, Math.max(v, worst?.[k] ?? v)]));
      await tx`insert into ${s}.unusual_activity_alerts (alert_key, module, numbers)
        values (${card.key}, ${card.module}, ${tx.json(numbers)})
        on conflict (alert_key) do update set module = excluded.module, numbers = excluded.numbers, alerted_at = now()`;
      const detail = unusualActivityDetail(card);
      await tx`insert into ${s}.notifications (kind, customer_id, customer_name, detail)
        values ('unusual-activity', '', ${cardName(card)}, ${tx.json({ ...detail })})`;
      created++;
    }
    return { baselined: false, created, unavailable };
  });
}
