import { BackButton } from "@/components/shared/back-button";
import { Skeleton } from "@/components/ui/skeleton";
import { DETAIL_CARD, DETAIL_GRID, DETAIL_SIDE } from "@/features/orders/transaction-detail-view";

const SIDE = [{ title: "Order summary", rows: 6 }, { title: "Payment details", rows: 4 }, { title: "Transaction breakdown", rows: 4 }];

function Rows({ count }: { count: number }) {
  return Array.from({ length: count }, (_, r) => (
    <div key={r} className="flex justify-between gap-6"><Skeleton className="h-4 w-36" /><Skeleton className="h-4 w-48" /></div>
  ));
}

/** Static chrome renders as-is; only the transaction's own data is skeleton. Same two columns as the page. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading transaction" className="h-[calc(100vh-4rem)] overflow-hidden px-8 py-7">
      <div className="space-y-5">
        <div className="space-y-2">
          <BackButton href="/transactions" label="Transactions" />
          <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Transaction</h1>
        </div>
        <div className={DETAIL_GRID}>
          <section className={`${DETAIL_CARD} space-y-3`}>
            <div className="space-y-1">
              <p className="text-sm font-medium text-[#6e6680]">Transaction amount</p>
              <Skeleton className="h-9 w-36" />
            </div>
            <Rows count={12} />
          </section>
          <div className={DETAIL_SIDE}>
            {SIDE.map(({ title, rows }) => (
              <section key={title} className={`${DETAIL_CARD} space-y-3`}>
                <h2 className="text-[15px] font-semibold text-[#1f1a2e]">{title}</h2>
                <Rows count={rows} />
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
