import { StatusTabs } from "@/components/shared/status-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { TABS } from "./fulfilment";
import { BOARD_COLUMNS, COLUMN_FRAME, COLUMNS_FRAME } from "./fulfilment-layout";
import { MoveRules } from "./move-rules";
import { CELL, COLUMNS, HEAD, ROW } from "./order-layout";
import { TabNav, type OrderListParams } from "./order-list";
import { ViewToggle } from "./order-view-toggle";

/** Static chrome renders as-is; only the data (counts and rows, or cards) is skeleton. */
export function OrdersSkeleton({ params }: { params: OrderListParams }) {
  if (params.view === "cards") return <BoardSkeleton params={params} />;

  return (
    <div role="status" aria-label="Loading Orders" className="flex min-h-0 flex-1 flex-col gap-5">
      <TabNav params={params} count={() => <Skeleton className="h-4 w-5" />} />

      <div className="flex min-h-0 flex-1 flex-col gap-[14px] rounded-xl border border-[#e6e1ee] bg-white p-5">
        <div className="min-h-0 flex-1 overflow-hidden">
          <div className="min-w-[860px]">
            <div className={cn(ROW, "border-b border-[#efebf4] bg-white py-1.5 text-xs font-medium leading-[normal] text-[#6e6680]")}>
              {COLUMNS.map((col) => (
                <div key={col.header} className={cn(HEAD, col.className)}>
                  {col.header}
                </div>
              ))}
            </div>
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className={cn(ROW, "border-b border-[#efebf4] py-[11px]")}>
                {COLUMNS.map((col) => (
                  <div key={col.header} className={cn(CELL, col.className)}>
                    <Skeleton className="h-4 w-3/4" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The card view's frame, in the board's own layout, so nothing shifts when the Orders arrive. */
function BoardSkeleton({ params }: { params: OrderListParams }) {
  return (
    <div role="status" aria-label="Loading Orders" className="flex min-h-0 flex-1 flex-col gap-5">
      <div className="flex shrink-0 items-center gap-2">
        <StatusTabs
          label="Order board tabs"
          className="min-w-0 flex-1"
          active={TABS[0].key as string}
          tabs={TABS.map(({ key, label }) => ({ key: key as string, label, count: <Skeleton className="inline-block h-3 w-3" /> }))}
        />
        <ViewToggle params={params} />
      </div>
      <div className={COLUMNS_FRAME}>
        {BOARD_COLUMNS.map(({ key, label }) => (
          <section key={key} aria-label={label} className={COLUMN_FRAME}>
            <h2 className="px-1 pb-2 text-[13px] font-semibold text-[#1f1a2e]">{label}</h2>
            <ul className="space-y-2.5">
              {Array.from({ length: 2 }, (_, i) => (
                <li key={i} className="flex flex-col gap-1.5 rounded-xl border border-[#e6e1ee] bg-white p-3.5">
                  <Skeleton className="h-4 w-12" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3.5 w-full" />
                  <Skeleton className="h-8 w-full rounded-lg" />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <MoveRules />
    </div>
  );
}
