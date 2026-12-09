import { StatusTabs } from "@/components/shared/status-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { ListToolbarSkeleton } from "@/components/shared/table-controls/table-toolbar";
import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { COD_ENABLED } from "@/features/orders/payment-methods";
import { MONEY_CARDS, PAYMENTS_SUBTITLE, STEPS } from "@/features/orders/payments-layout";
import { LEDGER_TABS, TRANSACTION_PERIOD_LABELS } from "@/features/orders/transactions-ledger";

/** The All tab's columns, as the table will show them. */
const HEADERS = ["Created", "Status", "Amount", "Type", "Method", "Reference"];

const STATS = MONEY_CARDS;

/** Static chrome renders as-is; only the data (stat figures, counts, rows) is skeleton. */
export default function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading payments"
      className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7"
    >
      <div className="flex shrink-0 items-center justify-between gap-6">
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Transactions</h1>
          <p className="text-sm leading-[normal] text-[#6e6680]">{PAYMENTS_SUBTITLE}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          {Object.values(TRANSACTION_PERIOD_LABELS).map((label) => <Skeleton key={label} className="h-9 w-16 rounded-lg" />)}
          <Skeleton className="h-9 w-24 rounded-lg" />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5">
        <div className="flex shrink-0 gap-4">
          {STATS.map((label) => (
            <div
              key={label}
              className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-xl border border-[#e6e1ee] bg-white px-5 py-4 leading-[normal]"
            >
              <p className="text-[13px] font-medium text-[#71717a]">{label}</p>
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-4 w-36" />
            </div>
          ))}
        </div>

        <ListToolbarSkeleton menus={4} />
        <StatusTabs
          label="Payment tabs"
          active="all"
          tabs={[{ key: "all", label: "All" }, ...LEDGER_TABS].map(({ key, label }) => ({ key: key as string, label, count: <Skeleton className="inline-block h-3 w-3" /> }))}
        />

        <div className="flex min-h-0 flex-1 gap-4">
          <TableCard className="overflow-hidden">
            <Table aria-label="Transactions">
              <TableHeader>
                <TableRow>{HEADERS.map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>
                {Array.from({ length: 8 }, (_, i) => (
                  <TableRow key={i}>
                    {HEADERS.map((h) => <TableCell key={h}><Skeleton className="h-4 w-3/4" /></TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
          <div className="hidden w-[340px] shrink-0 flex-col gap-4 overflow-hidden 2xl:flex">
            <section className="flex flex-col gap-3.5 rounded-xl border border-[#e6e1ee] bg-white p-5 leading-[normal]">
              <h2 className="text-[15px] font-semibold text-[#18181b]">How a payment is confirmed</h2>
              {STEPS.map(({ title, note }, i) => (
                <div key={title} className="flex items-start gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#efe6f8] text-xs font-semibold text-[#5b2a86]">
                    {i + 1}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <p className="text-sm font-medium text-[#18181b]">{title}</p>
                    <p className="text-xs text-[#71717a]">{note}</p>
                  </div>
                </div>
              ))}
            </section>
            {COD_ENABLED ? (
              <section className="flex flex-col gap-3.5 rounded-xl border border-[#e6e1ee] bg-white p-5 leading-[normal]">
                <h2 className="text-[15px] font-semibold text-[#18181b]">Cash on delivery</h2>
                <p className="text-[13px] text-[#71717a]">
                  The Order ships as COD to collect and shows as Pending under Payment until it is delivered, then counts as collected.
                </p>
              </section>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
