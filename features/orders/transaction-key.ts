/**
 * The transaction page's address: the same ids the All transactions ledger uses for its lines. A Xendit transaction id
 * (`txn_…`); `cod-<Order id>` for Cash on Delivery collected on delivery, `cod-to-collect-<Order id>` for Cash on
 * Delivery still out with the courier; `invoice-<Xendit invoice id>` for an online payment from the shop's own records;
 * `refund-<refund id>` for a refund Xendit has no line for yet, and `refund-return-<Return id>` for an older refund
 * recorded on its Return.
 */
export type TransactionKey =
  | { kind: "xendit"; id: string }
  | { kind: "cod"; orderId: number; pending: boolean }
  | { kind: "invoice"; invoiceId: string }
  | { kind: "refund"; refundId: string }
  | { kind: "refund-return"; returnId: number };

export const transactionHref = (entryId: string) => `/transactions/${encodeURIComponent(entryId)}`;

/** Null for anything else; such an id never reaches the storefront, Xendit or the database. */
export function parseTransactionKey(raw: string): TransactionKey | null {
  const cod = /^cod-(to-collect-)?(\d{1,9})$/.exec(raw);
  if (cod) return { kind: "cod", orderId: Number(cod[2]), pending: cod[1] !== undefined };
  const invoice = /^invoice-([A-Za-z0-9_-]{1,100})$/.exec(raw);
  if (invoice) return { kind: "invoice", invoiceId: invoice[1] };
  // Checked before the Xendit id below, which would also match these.
  const returnRefund = /^refund-return-(\d{1,9})$/.exec(raw);
  if (returnRefund) return { kind: "refund-return", returnId: Number(returnRefund[1]) };
  const refund = /^refund-([A-Za-z0-9_-]{1,100})$/.exec(raw);
  if (refund) return { kind: "refund", refundId: refund[1] };
  return /^[A-Za-z0-9_-]{1,100}$/.test(raw) ? { kind: "xendit", id: raw } : null;
}
