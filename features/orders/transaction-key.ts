/**
 * The transaction page's address: a Xendit transaction id (`txn_…`), `cod-<Order id>` for Cash on Delivery
 * collected on delivery, or `invoice-<Xendit invoice id>` for an online payment from the shop's own records, the same
 * ids the All transactions ledger uses for its lines.
 */
export type TransactionKey = { kind: "xendit"; id: string } | { kind: "cod"; orderId: number } | { kind: "invoice"; invoiceId: string };

export const transactionHref = (entryId: string) => `/transactions/${encodeURIComponent(entryId)}`;

/** Null for anything that is neither; such an id never reaches the storefront or Xendit. */
export function parseTransactionKey(raw: string): TransactionKey | null {
  const cod = /^cod-(\d{1,9})$/.exec(raw);
  if (cod) return { kind: "cod", orderId: Number(cod[1]) };
  const invoice = /^invoice-([A-Za-z0-9_-]{1,100})$/.exec(raw);
  if (invoice) return { kind: "invoice", invoiceId: invoice[1] };
  return /^[A-Za-z0-9_-]{1,100}$/.test(raw) ? { kind: "xendit", id: raw } : null;
}
