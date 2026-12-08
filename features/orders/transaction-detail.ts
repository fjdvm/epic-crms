import type postgres from "postgres";

import type { OrderLine } from "@/features/customer-profiles/orders";
import { customerNameSql } from "@/lib/deleted-customer";

import { COD_OPEN } from "./payments";
import { readRefundedReturns, type RefundRow } from "./refunds";

/** The Order behind a transaction, for the transaction page's Order and breakdown rows. Centavos. */
export interface TransactionOrder {
  id: number;
  customerName: string;
  status: string;
  paymentMethod: string;
  fulfillmentMethod: string;
  createdAt: Date;
  /** What the Customer ordered, for the Order summary card. */
  lines: OrderLine[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  /** Cash on Delivery collected on delivery; null until it is. */
  cod: { amount: number; at: Date; byName: string | null } | null;
  /** A Cash on Delivery Order whose cash is still out with the courier (Pending on the ledger). */
  codToCollect: boolean;
}

/** Null when the Order does not exist (for example a Xendit payment for an Order that was removed). */
export async function transactionOrder(sql: postgres.Sql, id: number): Promise<TransactionOrder | null> {
  const [row] = await sql<{
    id: number; full_name: string; status: string; payment_method: string; fulfillment_method: string; created_at: Date; subtotal: number;
    delivery_fee: number | null; total: number | null; cod_amount: string | null; cod_at: string | null; cod_by_name: string | null;
    delivered_at: string | null; collected_at: string | null;
  }[]>`
    select o.id, ${sql.unsafe(customerNameSql("c"))} as full_name, o.status, o.payment_method, o.fulfillment_method, o.created_at,
      o.subtotal_in_centavos as subtotal, o.delivery_fee_in_centavos as delivery_fee,
      to_jsonb(o)->>'total_in_centavos' as total,
      to_jsonb(o)->>'cod_collected_amount_in_centavos' as cod_amount, to_jsonb(o)->>'cod_collected_at' as cod_at,
      to_jsonb(o)->>'cod_collected_by_name' as cod_by_name, to_jsonb(o)->>'delivered_at' as delivered_at, to_jsonb(o)->>'collected_at' as collected_at
    from public.orders o join public.customers c on c.id = o.customer_id
    where o.id = ${id}`;
  if (!row) return null;
  const lines = await sql<{ id: number; product_name: string; size_label: string; price_in_centavos: number; quantity: number }[]>`
    select id, product_name, size_label, price_in_centavos, quantity from public.order_lines where order_id = ${id} order by id`;
  const subtotal = Number(row.subtotal);
  const deliveryFee = Number(row.delivery_fee ?? 0);
  const total = row.total !== null ? Number(row.total) : subtotal + deliveryFee;
  const done = row.payment_method === "cash-on-delivery" && ["delivered", "received", "collected"].includes(row.status);
  const codAt = row.cod_at ?? row.delivered_at ?? row.collected_at;
  return {
    id: row.id, customerName: row.full_name, status: row.status, paymentMethod: row.payment_method,
    fulfillmentMethod: row.fulfillment_method, createdAt: new Date(row.created_at),
    lines: lines.map((l) => ({ id: l.id, product: l.product_name, size: l.size_label, quantity: Number(l.quantity), price: Number(l.price_in_centavos) })),
    subtotal, deliveryFee, total,
    codToCollect: row.payment_method === "cash-on-delivery" && COD_OPEN.includes(row.status),
    // The same amount the ledger lists: the cash recorded at delivery, or the Order's total before collection was recorded.
    cod: done && codAt ? { amount: row.cod_amount !== null ? Number(row.cod_amount) : subtotal + deliveryFee, at: new Date(codAt), byName: row.cod_by_name } : null,
  };
}

const SOURCE_LABEL: Record<string, string> = { cancellation: "cancelled", "dispatched-cancellation": "cancelled after dispatch" };

/**
 * One refund from the storefront's `order_refunds`, in the ledger's shape, for its transaction page. Null when there is
 * no such refund or the storefront has not granted the table.
 */
export async function transactionRefund(sql: postgres.Sql, refundId: string): Promise<RefundRow | null> {
  const [{ present }] = await sql<{ present: boolean }[]>`select to_regclass(${"public.order_refunds"}) is not null as present`;
  if (!present) return null;
  const [row] = await sql<{
    id: string; order_id: number; customer: string; source: string; source_id: string; amount: string; rail: string | null; status: string;
    xendit_id: string | null; method: string | null; failure_reason: string | null; approved_by: string | null; created_at: string; settled_at: string | null;
  }[]>`
    select r.id::text as id, r.order_id, ${sql.unsafe(customerNameSql("c"))} as customer, r.source, r.source_id::text as source_id,
      r.amount_in_centavos::text as amount, to_jsonb(r)->>'rail' as rail, r.status, to_jsonb(r)->>'xendit_id' as xendit_id,
      to_jsonb(r)->>'destination_method' as method, to_jsonb(r)->>'failure_reason' as failure_reason,
      to_jsonb(r)->>'approved_by_name' as approved_by, to_jsonb(r)->>'created_at' as created_at, to_jsonb(r)->>'settled_at' as settled_at
    from public.order_refunds r join public.orders o on o.id = r.order_id join public.customers c on c.id = o.customer_id
    where r.id::text = ${refundId}`;
  if (!row) return null;
  const returnId = row.source === "return" ? Number(row.source_id) : null;
  const createdAt = new Date(row.created_at);
  return {
    refundId: row.id, source: row.source as RefundRow["source"], status: row.status as RefundRow["status"], rail: (row.rail ?? undefined) as RefundRow["rail"],
    failureReason: row.failure_reason,
    returnId: returnId !== null && Number.isSafeInteger(returnId) ? returnId : null,
    number: row.source === "return" ? `RMA-${row.source_id}` : `Order #${row.order_id} ${SOURCE_LABEL[row.source] ?? "cancelled"}`,
    orderId: Number(row.order_id), customer: row.customer, amountInCentavos: Number(row.amount), method: row.method, reference: row.xendit_id,
    settledBy: row.approved_by, refundedAt: row.settled_at ? new Date(row.settled_at) : createdAt, createdAt,
  };
}

/** An older refund recorded on its Return (no storefront refund row), for its transaction page. Null when there is none. */
export async function transactionReturnRefund(sql: postgres.Sql, returnId: number): Promise<RefundRow | null> {
  return (await readRefundedReturns(sql, sql`r.id = ${returnId}`))[0] ?? null;
}
