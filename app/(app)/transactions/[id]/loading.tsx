import { BackButton } from "@/components/shared/back-button";
import { Skeleton } from "@/components/ui/skeleton";
import { DETAIL_CARD } from "@/features/orders/transaction-detail-view";

const CARDS = [{ title: null, rows: 12 }, { title: "Payment details", rows: 4 }, { title: "Transaction breakdown", rows: 4 }];

/** Static chrome renders as-is; only the transaction's own data is skeleton. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading transaction" className="h-[calc(100vh-4rem)] overflow-hidden px-8 py-7">
      <div className="mx-auto max-w-[1100px] space-y-5">
        <div className="space-y-2">
          <BackButton href="/transactions" label="Transactions" />
          <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Transaction</h1>
        </div>
        {CARDS.map(({ title, rows }, i) => (
          <section key={i} className={`${DETAIL_CARD} space-y-3`}>
            {title ? <h2 className="text-sm font-semibold text-[#1f1a2e]">{title}</h2> : (
              <div className="space-y-1">
                <p className="text-xs font-medium text-[#6e6680]">Transaction amount</p>
                <Skeleton className="h-8 w-32" />
              </div>
            )}
            {Array.from({ length: rows }, (_, r) => (
              <div key={r} className="flex justify-between gap-6"><Skeleton className="h-4 w-36" /><Skeleton className="h-4 w-48" /></div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
