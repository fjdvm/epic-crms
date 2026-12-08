import type postgres from "postgres";

import type { PaidInvoice } from "./transactions-ledger";

/** The most paid invoices the ledger lists at once, like Xendit's own cap. */
export const MAX_PAID_INVOICES = 500;

/**
 * Online payments the storefront recorded from Xendit's webhook, paid in [from, to), newest first. The ledger shows
 * them when Xendit's transaction list fails or has not listed a payment yet, so a paid Order never goes missing.
 */
export async function loadPaidInvoices(sql: postgres.Sql, range: { from?: Date; to?: Date } = {}): Promise<PaidInvoice[]> {
  // Ask first, so a storefront that has not granted the table yet gives an empty list, not an error.
  const [{ present }] = await sql<{ present: boolean }[]>`select to_regclass(${"public.order_xendit_invoices"}) is not null as present`;
  if (!present) return [];
  const rows = await sql<InvoiceRow[]>`
    select id, order_id, paid_at, coalesce(paid_amount_in_centavos, amount_in_centavos) as amount, payment_channel
    from public.order_xendit_invoices
    where status in ('PAID', 'SETTLED') and paid_at is not null
      ${range.from ? sql`and paid_at >= ${range.from}` : sql``}
      ${range.to ? sql`and paid_at < ${range.to}` : sql``}
    order by paid_at desc, id desc
    limit ${MAX_PAID_INVOICES}`;
  return rows.map(toPaidInvoice);
}

type InvoiceRow = { id: string; order_id: number; paid_at: Date; amount: number; payment_channel: string | null };
const toPaidInvoice = (r: InvoiceRow): PaidInvoice => ({
  invoiceId: r.id, orderId: Number(r.order_id), paidAt: new Date(r.paid_at), amount: Number(r.amount), channel: r.payment_channel,
});

/** One paid invoice, for its transaction page; null when it is not a paid invoice (or the table is not granted). */
export async function loadPaidInvoice(sql: postgres.Sql, invoiceId: string): Promise<PaidInvoice | null> {
  const [{ present }] = await sql<{ present: boolean }[]>`select to_regclass(${"public.order_xendit_invoices"}) is not null as present`;
  if (!present) return null;
  const [row] = await sql<InvoiceRow[]>`
    select id, order_id, paid_at, coalesce(paid_amount_in_centavos, amount_in_centavos) as amount, payment_channel
    from public.order_xendit_invoices
    where id = ${invoiceId} and status in ('PAID', 'SETTLED') and paid_at is not null`;
  return row ? toPaidInvoice(row) : null;
}
