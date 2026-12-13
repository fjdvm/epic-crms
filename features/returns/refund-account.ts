import type postgres from "postgres";

import { readDestination } from "./refund-destination";

import type { RefundAccount } from "./refund-account-view";

export type { RefundAccount } from "./refund-account-view";

/** The account for a refund not opened yet, read the same way the storefront will choose it. Null when there is none. */
export async function refundAccountFor(sql: postgres.Sql, input: { orderId: number; returnId?: number | null }): Promise<RefundAccount | null> {
  try {
    if (input.returnId) {
      const [row] = await sql<{ refund_method: string | null; refund_account_name: string | null; refund_account_number: string | null; refund_bank_name: string | null }[]>`
        select to_jsonb(r)->>'refund_method' as refund_method, to_jsonb(r)->>'refund_account_name' as refund_account_name,
          to_jsonb(r)->>'refund_account_number' as refund_account_number, to_jsonb(r)->>'refund_bank_name' as refund_bank_name
        from public.order_returns r where r.id = ${input.returnId}`;
      const given = row ? readDestination(row) : null;
      if (given) return { ...given, source: "request" };
    }
    const [saved] = await sql<{ method: string; account_name: string; account_number: string; bank_name: string | null }[]>`
      select d.method, d.account_name, d.account_number, d.bank_name from public.customer_refund_destinations d
      join public.orders o on o.customer_id = d.customer_id where o.id = ${input.orderId}`;
    const fromSaved = saved ? readDestination({ refund_method: saved.method, refund_account_name: saved.account_name, refund_account_number: saved.account_number, refund_bank_name: saved.bank_name }) : null;
    if (fromSaved) return { ...fromSaved, source: "saved" };
    const [customer] = await sql<{ full_name: string; contact_number: string | null }[]>`
      select c.full_name, c.contact_number from public.customers c join public.orders o on o.customer_id = c.id where o.id = ${input.orderId}`;
    const number = customer?.contact_number?.replace(/^\+63/, "0").replace(/[\s-]/g, "");
    if (customer && number && /^09\d{9}$/.test(number)) return { method: "gcash", accountName: customer.full_name, accountNumber: number, bankName: null, source: "contact-number" };
    return null;
  } catch (error) {
    console.error("The refund account could not be read", error);
    return null;
  }
}

/** A pending refund for this source, as the storefront keeps it; null when none is waiting to be sent. */
export interface PendingRefund { id: string; amountInCentavos: number; account: RefundAccount | null }

export async function pendingManualRefund(sql: postgres.Sql, source: { kind: "return"; returnId: number } | { kind: "cancellation"; orderId: number }): Promise<PendingRefund | null> {
  try {
    const [{ present }] = await sql<{ present: boolean }[]>`select to_regclass(${"public.order_refunds"}) is not null as present`;
    if (!present) return null;
    const rows = await sql<{ id: string; amount_in_centavos: number; method: string | null; name: string | null; number: string | null; bank: string | null; source: string | null }[]>`
      select r.id, r.amount_in_centavos, r.destination_method as method, to_jsonb(r)->>'destination_account_name' as name,
        to_jsonb(r)->>'destination_account_number' as number, to_jsonb(r)->>'destination_bank_name' as bank, to_jsonb(r)->>'destination_source' as source
      from public.order_refunds r
      where r.rail = 'manual' and r.status = 'pending' and ${source.kind === "return"
        ? sql`r.source = 'return' and r.source_id = ${String(source.returnId)}`
        : sql`r.source in ('cancellation', 'dispatched-cancellation') and r.order_id = ${source.orderId}`}
      order by r.created_at desc limit 1`;
    const row = rows[0];
    if (!row) return null;
    const read = readDestination({ refund_method: row.method, refund_account_name: row.name, refund_account_number: row.number, refund_bank_name: row.bank });
    const known = ["request", "saved", "contact-number"].includes(row.source ?? "") ? row.source as RefundAccount["source"] : null;
    return { id: row.id, amountInCentavos: Number(row.amount_in_centavos), account: read ? { ...read, source: known } : null };
  } catch (error) {
    console.error("The pending refund could not be read", error);
    return null;
  }
}
