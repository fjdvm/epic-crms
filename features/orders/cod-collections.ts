import type postgres from "postgres";

import { orderTotalSql } from "@/features/customer-profiles/rules";

import type { CodCollection } from "./transactions-ledger";

/** The most COD lines the ledger lists at once. */
export const MAX_COD_COLLECTIONS = 500;

/**
 * Cash on Delivery collected in [from, to): delivered (or picked up) COD Orders, newest first. The amount is the
 * cash recorded at delivery, or the Order's total for Orders completed before collection was recorded.
 */
export async function codCollections(sql: postgres.Sql, range: { from?: Date; to?: Date } = {}): Promise<CodCollection[]> {
  const rows = await sql<{ id: number; collected_at: Date; amount: number }[]>`
    select * from (
      select o.id,
        coalesce(o.cod_collected_at, o.delivered_at, o.collected_at) as collected_at,
        coalesce(o.cod_collected_amount_in_centavos, ${orderTotalSql(sql, "o")}) as amount
      from public.orders o
      where o.payment_method = 'cash-on-delivery' and o.status in ('delivered', 'received', 'collected')
    ) c
    where c.collected_at is not null
      ${range.from ? sql`and c.collected_at >= ${range.from}` : sql``}
      ${range.to ? sql`and c.collected_at < ${range.to}` : sql``}
    order by c.collected_at desc, c.id desc
    limit ${MAX_COD_COLLECTIONS}`;
  return rows.map((r) => ({ orderId: r.id, collectedAt: new Date(r.collected_at), amount: Number(r.amount) }));
}
