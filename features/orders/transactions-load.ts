import { loadPayments } from "@/features/orders/actions";
import { codCollections } from "@/features/orders/cod-collections";
import { loadPaidInvoices } from "@/features/orders/online-payments";
import { COD_ENABLED } from "@/features/orders/payment-methods";
import { codToCollect, summarize } from "@/features/orders/payments";
import { loadRefundRows } from "@/features/orders/refunds";
import { loadShopMovement } from "@/features/orders/shop-balance";
import { loadLastSync, loadSavedXendit, syncIsStale } from "@/features/orders/xendit-log";
import { crmsDatabase } from "@/lib/crms-db";
import { database } from "@/lib/db";

import { buildLedger, transactionRange, type LedgerView, type TransactionPeriod } from "./transactions-ledger";

export type TransactionsLoad =
  | { ok: false }
  | {
    ok: true;
    ledger: LedgerView;
    /** Centavos of Cash on Delivery still out with couriers. */
    toCollect: number;
    /** False when the refunds could not be read. */
    refundsRead: boolean;
  };

/**
 * The Transactions ledger for a period, as the page and its PDF report show it. Read-only: Xendit itself is read only by
 * a Manager's Sync with Xendit, so this never is. Each source may fail on its own and the rest still list; only the
 * Orders read failing fails the whole page.
 */
export async function loadTransactions(period: TransactionPeriod, { manager, now = new Date(), range: chosen }: {
  manager: boolean; now?: Date;
  /** Exact dates, half-open, for Settings › Reports; the page uses the period's own. */
  range?: { from: Date; to: Date };
}): Promise<TransactionsLoad> {
  const range = chosen ?? transactionRange(period, now);
  const savedXendit = Promise.all([loadSavedXendit(crmsDatabase(), range), loadLastSync(crmsDatabase())]).catch((error) => {
    console.error("The saved Xendit lines could not be read", error);
    return null;
  });
  const [result, refunds, saved, cod, invoices, shopMovement] = await Promise.all([
    loadPayments(),
    // Every refund (Returns and cancelled paid Orders), from the storefront. A read failure leaves the other tabs working.
    loadRefundRows(database(), range).catch((error) => {
      console.error("Refunds could not be read", error);
      return null;
    }),
    // The shop's saved copy of Xendit's lines and balance; Xendit itself is read only by a Manager's Sync with Xendit,
    // so opening the page is never rate-limited. Null (unreadable) leaves the work tabs working.
    savedXendit,
    // Cash on Delivery is hidden while COD_ENABLED is off (on since 2026-12-08): none of it is read or listed.
    COD_ENABLED ? codCollections(database(), range).catch((error) => {
      console.error("COD collections could not be read", error);
      return null;
    }) : [],
    // Online payments the storefront recorded, so a paid Order shows even when Xendit's list fails or lags.
    loadPaidInvoices(database(), range).catch((error) => {
      console.error("Paid Xendit invoices could not be read", error);
      return null;
    }),
    // The Balance card between syncs: the shop's own payments in and Xendit refunds out since the last sync (or ever).
    // A Sync with Xendit resets it to Xendit's own balance. A read failure leaves the synced balance alone.
    savedXendit.then((s) => (s === null ? null : loadShopMovement(database(), s[1]?.syncedAt ?? null))).catch((error) => {
      console.error("The shop's payments and refunds since the last sync could not be read", error);
      return null;
    }),
  ]);
  if (!result.ok) return { ok: false };

  // Cash on Delivery still out with couriers shows under Payment as Pending, whatever the period.
  const toCollect = COD_ENABLED ? result.rows.filter(codToCollect).map((r) => ({ orderId: r.id, createdAt: r.createdAt, amount: r.total })) : [];
  const [lines, sync] = saved ?? [[], null];
  return {
    ok: true,
    ledger: {
      entries: buildLedger(lines, cod, refunds, toCollect, invoices),
      period,
      xendit: sync,
      shopMovement,
      xenditStale: syncIsStale(sync, now),
      canSync: manager,
      codRead: cod !== null,
    },
    toCollect: summarize(result.rows, result.now).toCollect.centavos,
    refundsRead: refunds !== null,
  };
}
