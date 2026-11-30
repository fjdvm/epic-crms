import type postgres from "postgres";

import { customerNameSql } from "@/lib/deleted-customer";

/** The Order behind a transaction, for the transaction page's Order and breakdown rows. Centavos. */
export interface TransactionOrder {
  id: number;
  customerName: string;
  status: string;
  paymentMethod: string;
  createdAt: Date;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  /** Cash on Delivery collected on delivery; null until it is. */
  cod: { amount: number; at: Date; byName: string | null } | null;
}

/** Null when the Order does not exist (for example a Xendit payment for an Order that was removed). */
export async function transactionOrder(sql: postgres.Sql, id: number): Promise<TransactionOrder | null> {
  const [row] = await sql<{
    id: number; full_name: string; status: string; payment_method: string; created_at: Date; subtotal: number; discount: string | null;
    delivery_fee: number | null; total: number | null; cod_amount: string | null; cod_at: string | null; cod_by_name: string | null;
    delivered_at: string | null; collected_at: string | null;
  }[]>`
    select o.id, ${sql.unsafe(customerNameSql("c"))} as full_name, o.status, o.payment_method, o.created_at,
      o.subtotal_in_centavos as subtotal, to_jsonb(o)->>'discount_in_centavos' as discount, o.delivery_fee_in_centavos as delivery_fee,
      to_jsonb(o)->>'total_in_centavos' as total,
      to_jsonb(o)->>'cod_collected_amount_in_centavos' as cod_amount, to_jsonb(o)->>'cod_collected_at' as cod_at,
      to_jsonb(o)->>'cod_collected_by_name' as cod_by_name, to_jsonb(o)->>'delivered_at' as delivered_at, to_jsonb(o)->>'collected_at' as collected_at
    from public.orders o join public.customers c on c.id = o.customer_id
    where o.id = ${id}`;
  if (!row) return null;
  const subtotal = Number(row.subtotal);
  const discount = Number(row.discount ?? 0);
  const deliveryFee = Number(row.delivery_fee ?? 0);
  const total = row.total !== null ? Number(row.total) : subtotal - discount + deliveryFee;
  const done = row.payment_method === "cash-on-delivery" && ["delivered", "received", "collected"].includes(row.status);
  const codAt = row.cod_at ?? row.delivered_at ?? row.collected_at;
  return {
    id: row.id, customerName: row.full_name, status: row.status, paymentMethod: row.payment_method, createdAt: new Date(row.created_at),
    subtotal, discount, deliveryFee, total,
    // The same amount the ledger lists: the cash recorded at delivery, or the Order's total before collection was recorded.
    cod: done && codAt ? { amount: row.cod_amount !== null ? Number(row.cod_amount) : subtotal + deliveryFee, at: new Date(codAt), byName: row.cod_by_name } : null,
  };
}
