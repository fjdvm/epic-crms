import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { loadPayments } from "@/features/orders/actions";
import { BackgroundRefresh } from "@/features/orders/background-refresh";
import { TransactionsView } from "@/features/orders/payment-queue";
import { codToCollect, summarize } from "@/features/orders/payments";
import { PAYMENTS_MODULE, RETURNS_MODULE } from "@/lib/portal/config";
import { database } from "@/lib/db";
import { loadRefundRows } from "@/features/orders/refunds";
import { shopRole } from "@/lib/portal/roles";
import { heldModules, requireModule } from "@/lib/portal/staff";
import { crmsDatabase } from "@/lib/crms-db";
import { codCollections } from "@/features/orders/cod-collections";
import { loadPaidInvoices } from "@/features/orders/online-payments";
import { loadLastSync, loadSavedXendit, syncIsStale } from "@/features/orders/xendit-log";
import { loadShopMovement } from "@/features/orders/shop-balance";
import { XenditSyncButton } from "@/features/orders/xendit-sync-button";
import { COD_ENABLED } from "@/features/orders/payment-methods";
import { PeriodNavigation, PeriodPicker } from "@/features/dashboard/period-navigation";
import { PAYMENTS_SUBTITLE } from "@/features/orders/payments-layout";
import {
  buildLedger, parseTransactionPeriod, parseTransactionTab, transactionRange, TRANSACTION_PERIOD_LABELS, TRANSACTION_PERIODS, type LedgerView,
} from "@/features/orders/transactions-ledger";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function PaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireModule(PAYMENTS_MODULE);
  const params = await searchParams;
  const period = parseTransactionPeriod(params.period);
  const initialTab = parseTransactionTab(params.tab);
  const range = transactionRange(period, new Date());

  const savedXendit = Promise.all([loadSavedXendit(crmsDatabase(), range), loadLastSync(crmsDatabase())]).catch((error) => {
    console.error("The saved Xendit lines could not be read", error);
    return null;
  });
  const [result, refunds, held, saved, cod, invoices, shopMovement] = await Promise.all([
    loadPayments(),
    // Every refund (Returns and cancelled paid Orders), from the storefront. A read failure leaves the other tabs working.
    loadRefundRows(database(), range).catch((error) => {
      console.error("Refunds could not be read", error);
      return null;
    }),
    heldModules([RETURNS_MODULE]),
    // The shop's saved copy of Xendit's lines and balance; Xendit itself is read only by a Manager's Sync with Xendit,
    // so opening the page is never rate-limited. Null (unreadable) leaves the work tabs working.
    savedXendit,
    // Cash on Delivery is hidden for now (2026-12-06): none of it is read or listed.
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
  // Cash on Delivery still out with couriers shows under Payment as Pending, whatever the period.
  const toCollect = result.ok && COD_ENABLED ? result.rows.filter(codToCollect).map((r) => ({ orderId: r.id, createdAt: r.createdAt, amount: r.total })) : [];
  const [lines, sync] = saved ?? [[], null];
  const ledger: LedgerView = {
    entries: buildLedger(lines, cod, refunds, toCollect, invoices),
    period,
    xendit: sync,
    shopMovement,
    xenditStale: syncIsStale(sync, new Date()),
    canSync: shopRole(staff.role) === "manager",
    codRead: cod !== null,
  };

  if (!result.ok) {
    return (
      <div className="p-md sm:p-lg space-y-md">
        <BackgroundRefresh />
        <h1 className="text-2xl font-semibold leading-[normal] text-foreground">Transactions</h1>
        <Alert variant="destructive">
          <AlertTitle>Payments are temporarily unavailable</AlertTitle>
          <AlertDescription>
            CREOMS could not read the store&apos;s Orders. Reload to try again; if it keeps happening, tell
            whoever maintains CREOMS.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <BackgroundRefresh />
      <div className="flex shrink-0 items-center justify-between gap-6">
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Transactions</h1>
          <p className="text-sm leading-[normal] text-[#6e6680]">{PAYMENTS_SUBTITLE}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {ledger.canSync ? <XenditSyncButton period={period} /> : null}
          <PeriodNavigation preset={period} basePath="/transactions">
            <PeriodPicker exportable={false} prefetch={false} presets={TRANSACTION_PERIODS} labels={TRANSACTION_PERIOD_LABELS} />
          </PeriodNavigation>
        </div>
      </div>
      <TransactionsView ledger={ledger} toCollect={summarize(result.rows, result.now).toCollect.centavos} refundsRead={refunds !== null}
        canOpenReturns={held.includes(RETURNS_MODULE)} canManage={shopRole(staff.role) === "manager"} initialTab={initialTab} />
    </div>
  );
}
