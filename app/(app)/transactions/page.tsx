import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { BackgroundRefresh } from "@/features/orders/background-refresh";
import { TransactionsView } from "@/features/orders/payment-queue";
import { PAYMENTS_MODULE, RETURNS_MODULE } from "@/lib/portal/config";
import { shopRole } from "@/lib/portal/roles";
import { heldModules, requireModule } from "@/lib/portal/staff";
import { XenditSyncButton } from "@/features/orders/xendit-sync-button";
import { PeriodNavigation, PeriodPicker } from "@/features/dashboard/period-navigation";
import { PAYMENTS_SUBTITLE } from "@/features/orders/payments-layout";
import { loadTransactions } from "@/features/orders/transactions-load";
import {
  parseTransactionPeriod, parseTransactionTab, TRANSACTION_PERIOD_LABELS, TRANSACTION_PERIODS,
} from "@/features/orders/transactions-ledger";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function PaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireModule(PAYMENTS_MODULE);
  const params = await searchParams;
  const period = parseTransactionPeriod(params.period);
  const initialTab = parseTransactionTab(params.tab);
  const manager = shopRole(staff.role) === "manager";
  const [loaded, held] = await Promise.all([loadTransactions(period, { manager }), heldModules([RETURNS_MODULE])]);

  if (!loaded.ok) {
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
          {loaded.ledger.canSync ? <XenditSyncButton period={period} /> : null}
          <PeriodNavigation preset={period} basePath="/transactions">
            <PeriodPicker prefetch={false} presets={TRANSACTION_PERIODS} labels={TRANSACTION_PERIOD_LABELS}
              exportPath="/api/transactions/pdf" exportLabel="Report" />
          </PeriodNavigation>
        </div>
      </div>
      <TransactionsView ledger={loaded.ledger} toCollect={loaded.toCollect} refundsRead={loaded.refundsRead}
        canOpenReturns={held.includes(RETURNS_MODULE)} canManage={manager} initialTab={initialTab} />
    </div>
  );
}
