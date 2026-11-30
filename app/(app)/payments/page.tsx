import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { loadPayments } from "@/features/orders/actions";
import { BackgroundRefresh } from "@/features/orders/background-refresh";
import { PaymentsView } from "@/features/orders/payment-queue";
import { PAYMENTS_MODULE, RETURNS_MODULE } from "@/lib/portal/config";
import { database } from "@/lib/db";
import { loadRefunds } from "@/features/orders/refunds";
import { heldModules, requireModule } from "@/lib/portal/staff";
import { approvals } from "@/features/approvals/server";
import { toView, WAITING } from "@/features/approvals/view";
import { shopRole } from "@/lib/portal/roles";
import { readXenditLedger } from "@/lib/storefront";
import { codCollections } from "@/features/orders/cod-collections";
import { PeriodNavigation, PeriodPicker } from "@/features/dashboard/period-navigation";
import { PAYMENTS_SUBTITLE } from "@/features/orders/payments-layout";
import {
  buildLedger, parseTransactionPeriod, transactionRange, TRANSACTION_PERIOD_LABELS, TRANSACTION_PERIODS, type LedgerView,
} from "@/features/orders/transactions-ledger";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function PaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireModule(PAYMENTS_MODULE);
  const period = parseTransactionPeriod((await searchParams).period);
  const range = transactionRange(period, new Date());

  const [result, refunds, held, xendit, cod] = await Promise.all([
    loadPayments(),
    // A refund is settled on its Return; Payments only records it. A read failure leaves the other tabs working.
    loadRefunds(database()).catch((error) => {
      console.error("Refunds could not be read", error);
      return null;
    }),
    heldModules([RETURNS_MODULE]),
    // Read-only, through the storefront (which holds the Xendit key); null leaves the work tabs working.
    readXenditLedger(range),
    codCollections(database(), range).catch((error) => {
      console.error("COD collections could not be read", error);
      return null;
    }),
  ]);
  const ledger: LedgerView = {
    entries: buildLedger(xendit, cod),
    period,
    xendit: xendit && { balanceInCentavos: xendit.balanceInCentavos, testMode: xendit.testMode, truncated: xendit.truncated },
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

  const requests = (await approvals().list(staff, PAYMENTS_MODULE).catch(() => []))
    .map((row) => toView(row as unknown as Record<string, unknown>))
    .filter((r) => r.action === "payment.approve-anyway");
  const approvalsByOrder: Record<number, { approvalId?: string; waiting?: boolean }> = {};
  for (const r of requests) {
    const entry = (approvalsByOrder[Number(r.targetId)] ??= {});
    if (r.status === "approved") entry.approvalId ??= r.id;
    if (WAITING.includes(r.status)) entry.waiting = true;
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <BackgroundRefresh />
      <div className="flex shrink-0 items-start justify-between gap-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Transactions</h1>
          <p className="text-sm leading-[normal] text-[#6e6680]">{PAYMENTS_SUBTITLE}</p>
        </div>
        <PeriodNavigation preset={period} basePath="/payments">
          <PeriodPicker exportable={false} presets={TRANSACTION_PERIODS} labels={TRANSACTION_PERIOD_LABELS} />
        </PeriodNavigation>
      </div>
      <PaymentsView rows={result.rows} now={result.now} role={shopRole(staff.role)} approvals={approvalsByOrder}
        refunds={refunds} canOpenReturns={held.includes(RETURNS_MODULE)} ledger={ledger} />
    </div>
  );
}
