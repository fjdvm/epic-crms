import type postgres from "postgres";

import { customerNameSql } from "@/lib/deleted-customer";

import { PAYMENTS_WINDOW_DAYS } from "./payments";

import { listStorefrontRefunds, type StorefrontRefund } from "@/lib/storefront";
import type { RefundAccount } from "@/features/returns/refund-account-view";

/** Where a refund stands: what Xendit (or a Manager by hand) did with the money. */
export type RefundState = StorefrontRefund["status"];

/**
 * One refund, as the Transactions page lists it: for a Return, a cancelled Order or a cancellation after dispatch.
 * Since 2026-12-13 a Manager sends it by hand and marks it Refunded; older ones went through Xendit. Older refunds
 * recorded on a Return by hand are "manual-done".
 */
export interface RefundRow {
  /** The storefront's refund id; null on an older refund read from its Return. */
  refundId?: string | null;
  source?: StorefrontRefund["source"];
  status?: RefundState;
  /** How Xendit sends it: against the GCash or Maya invoice, or as a payout to an account. */
  rail?: StorefrontRefund["rail"];
  failureReason?: string | null;
  /** Null for a cancellation's refund. */
  returnId: number | null;
  /** "RMA-15", or "Order #7 cancelled". */
  number: string;
  orderId: number;
  customer: string;
  /** What was sent back, in centavos: the recorded refund, or the Return's items and Delivery fee for older refunds without details. */
  amountInCentavos: number;
  /** How the money was sent back; null on a refund recorded before the details existed. */
  method: string | null;
  reference: string | null;
  /** Who marked the Return Refunded, from the storefront's history. */
  settledBy: string | null;
  /** When it was settled (or recorded, for older refunds). */
  refundedAt: Date;
  /** When the refund was made; the ledger lists it then, as Xendit does. Absent on refunds recorded on Returns only. */
  createdAt?: Date;
  /** Where a Manager sends it by hand, in full; only Manager-level screens show it. */
  account?: RefundAccount | null;
}

/** Refunds recorded on Returns, newest first, for those `where` picks. The storefront owns these rows; CREOMS only reads them. */
export async function readRefundedReturns(sql: postgres.Sql, where: postgres.PendingQuery<postgres.Row[]>): Promise<RefundRow[]> {
  const rows = await sql<{
    id: number; order_id: number; customer: string; amount: string; method: string | null; reference: string | null;
    settled_by: string | null; refunded_at: Date;
  }[]>`select r.id, r.order_id, ${sql.unsafe(customerNameSql("c"))} as customer,
      coalesce((to_jsonb(r)->>'refund_amount_in_centavos')::bigint,
        r.amount_in_centavos + coalesce((to_jsonb(r)->>'refund_delivery_fee_in_centavos')::bigint, 0))::text as amount,
      to_jsonb(r)->>'refund_paid_method' as method, to_jsonb(r)->>'refund_reference' as reference,
      (select h.actor_name from public.order_return_history h where h.return_id = r.id and h.status = 'refunded'
        order by h.occurred_at desc limit 1) as settled_by,
      r.refunded_at
    from public.order_returns r join public.orders o on o.id = r.order_id join public.customers c on c.id = o.customer_id
    where r.status = 'refunded' and ${where}
    order by r.refunded_at desc, r.id desc`;

  return rows.map((row) => ({
    returnId: row.id, number: `RMA-${row.id}`, orderId: row.order_id, customer: row.customer,
    amountInCentavos: Number(row.amount), method: row.method, reference: row.reference, settledBy: row.settled_by, refundedAt: row.refunded_at,
  }));
}

/** Refunds marked in the last 30 days, newest first. */
export async function loadRefunds(sql: postgres.Sql, now: Date = new Date()): Promise<RefundRow[]> {
  const since = new Date(now.getTime() - PAYMENTS_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  return readRefundedReturns(sql, sql`r.refunded_at >= ${since}`);
}

const SOURCE_LABEL: Record<StorefrontRefund["source"], string> = { cancellation: "cancelled", "dispatched-cancellation": "cancelled after dispatch", return: "" };

/**
 * Every refund created in the period, from the storefront (which holds the Xendit refunds), with each Customer's name.
 * When the storefront cannot be read, falls back to refunds recorded on Returns, so the tab still shows something true.
 */
export async function loadRefundRows(sql: postgres.Sql, range: { from?: Date; to?: Date }, now: Date = new Date()): Promise<RefundRow[]> {
  const refunds = await listStorefrontRefunds(range);
  if (refunds === null) return loadRefunds(sql, now);
  const orderIds = [...new Set(refunds.map((r) => r.orderId))];
  const names = orderIds.length
    ? await sql<{ id: number; customer: string }[]>`select o.id, ${sql.unsafe(customerNameSql("c"))} as customer
        from public.orders o join public.customers c on c.id = o.customer_id where o.id = any(${orderIds})`
    : [];
  const customer = new Map(names.map((row) => [Number(row.id), row.customer]));
  return refunds.map((r) => {
    const returnId = r.source === "return" ? Number(r.sourceId) : null;
    return {
      refundId: r.id, source: r.source, status: r.status, rail: r.rail, failureReason: r.failureReason,
      returnId: returnId !== null && Number.isSafeInteger(returnId) ? returnId : null,
      number: r.source === "return" ? `RMA-${r.sourceId}` : `Order #${r.orderId} ${SOURCE_LABEL[r.source]}`,
      orderId: r.orderId, customer: customer.get(r.orderId) ?? "–", amountInCentavos: r.amountInCentavos,
      method: r.destinationMethod, reference: r.manualReference ?? r.xenditId, settledBy: r.recordedByName ?? r.approvedByName,
      account: r.destination ? { method: r.destination.method, accountName: r.destination.accountName, accountNumber: r.destination.accountNumber, bankName: r.destination.bankName, source: r.destination.source } : null,
      refundedAt: new Date(r.settledAt ?? r.createdAt), createdAt: new Date(r.createdAt),
    };
  });
}
