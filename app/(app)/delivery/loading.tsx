import { cn } from "@/lib/utils";
import { TABLE_HEAD_ROW, TABLE_ROW } from "@/components/ui/table";
import { StatusTabs } from "@/components/shared/status-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { ListToolbarSkeleton } from "@/components/shared/table-controls/table-toolbar";
import { DELIVERY_TABS } from "@/features/orders/fulfilment";
import { PAGE_FRAME } from "@/features/orders/fulfilment-layout";
import { DELIVERY_COLUMNS } from "@/features/orders/delivery-layout";

/** Static chrome renders as-is, in the list's own frame; only the data (counts and rows) is skeleton. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading Delivery" className={PAGE_FRAME}>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Delivery</h1>
        <p className="text-sm leading-[normal] text-[#6e6680]">
          Every delivery and where it is now. Open one for the map, the rider and the courier&apos;s own status. Lalamove deliveries are marked delivered as soon as Lalamove completes them.
        </p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5">
        <ListToolbarSkeleton search={false} menus={7} />
        <StatusTabs
          label="Delivery"
          active={DELIVERY_TABS[0].key as string}
          tabs={DELIVERY_TABS.map(({ key, label }) => ({ key: key as string, label, count: <Skeleton className="inline-block h-3 w-3" /> }))}
        />
        <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-[#e6e1ee] bg-white px-4 py-2">
          <div className={cn("flex w-full gap-2", TABLE_HEAD_ROW)}>
            {DELIVERY_COLUMNS.map((col) => <div key={col.key} className={`flex ${col.className}`}>{col.header}</div>)}
          </div>
          <ul className="space-y-0">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className={cn("flex w-full gap-2", TABLE_ROW)}>
                {DELIVERY_COLUMNS.map((col) => <div key={col.key} className={`flex ${col.className}`}><Skeleton className="h-4 w-3/4" /></div>)}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
