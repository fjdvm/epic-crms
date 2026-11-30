import Link from "next/link";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * `count` is the store's Order total; without it (while loading) that figure is a skeleton, and `null` leaves it out
 * (the card view, which reads only the Orders on its board). `links` lists the header
 * links this person may open: ID checks (Approvals, Management) and Products & Stocks each need their own Module.
 */
export function PageHeader({ count, links = { idChecks: false, stock: false } }: { count?: number | null; links?: { idChecks: boolean; stock: boolean } }) {
  return (
    <div className="shrink-0 space-y-1">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Orders</h1>
        <div className="flex gap-2">
        {links.idChecks && (
          <Link href="/approvals?type=id-check" prefetch className="rounded-lg border border-[#e4e4e7] bg-white px-3.5 py-[9px] text-sm font-medium text-[#18181b]">
            ID checks
          </Link>
        )}
        {links.stock && (
          <Link href="/orders/stock" prefetch className="rounded-lg border border-[#e4e4e7] bg-white px-3.5 py-[9px] text-sm font-medium text-[#18181b]">
            Products
          </Link>
        )}
        </div>
      </div>
      <div className="flex items-center gap-1.5 text-sm leading-[normal] text-[#6e6680]">
        {count === undefined ? <Skeleton className="h-4 w-8" /> : count !== null && <span>{count}</span>}
        <span>Orders · placed on the store, shown here as the store has them</span>
      </div>
    </div>
  );
}
