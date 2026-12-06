import type postgres from "postgres";

import { CUSTOMER_CAUSED, type FailedDeliveryFlag } from "./failed-delivery";

/**
 * Each Customer's Customer-caused failed deliveries, newest first (owner's decision, 2026-12-07). Derived from the
 * storefront's `failed_deliveries` and the reason, so there is no table of its own. Read-only, for Staff and Managers: it
 * never blocks an Order, and the Customer never sees it. A read that fails shows no flag rather than breaking the page.
 */
export async function loadFailedDeliveryFlags(connect: () => postgres.Sql, customerIds: readonly string[]): Promise<Map<string, FailedDeliveryFlag[]>> {
  const flags = new Map<string, FailedDeliveryFlag[]>();
  const ids = [...new Set(customerIds)];
  if (ids.length === 0) return flags;
  try {
    const rows = await connect()<{ customer_id: string; order_id: number; reason: string; created_at: Date }[]>`
      select o.customer_id, f.order_id, f.reason, f.created_at
      from public.failed_deliveries f join public.orders o on o.id = f.order_id
      where o.customer_id = any(${ids}::text[]) and f.reason = any(${[...CUSTOMER_CAUSED]}::text[])
      order by f.created_at desc, f.id desc`;
    for (const row of rows) {
      const list = flags.get(row.customer_id) ?? [];
      list.push({ orderId: Number(row.order_id), reason: row.reason, at: new Date(row.created_at).toISOString() });
      flags.set(row.customer_id, list);
    }
  } catch (error) {
    console.error("The failed-delivery flags could not be read", error);
  }
  return flags;
}
