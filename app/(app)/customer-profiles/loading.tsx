import { TABLE_HEAD_ROW, TABLE_ROW } from "@/components/ui/table";
import { StatusTabs } from "@/components/shared/status-tabs";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { CELL, COLUMNS } from "@/features/customer-profiles/customer-list";
import { STAGES } from "@/features/customer-profiles/customers";
import { STAGE_LABELS } from "@/features/customer-profiles/rules";

const TABS = ["All", ...STAGES.map((s) => STAGE_LABELS[s])];

/** Static chrome renders as-is; only the data (counts, rows, paging) is skeleton. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading customers" className="space-y-5 px-xl py-7">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold leading-[normal] text-foreground">Customers</h1>
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Skeleton className="h-4 w-8" />
          <span>customers · one profile per person, matched by email or phone at checkout</span>
        </div>
      </div>

      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="relative w-full max-w-[24rem]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input disabled placeholder="Search name, email or contact number" className="pl-9" />
          </div>
          {/* The Sort dropdown; the page has no Add customer button (Customers sign up on the storefront). */}
          <Skeleton className="h-9 w-56 shrink-0 rounded-lg" />
        </div>

        <StatusTabs
          label="Stage"
          active="All"
          tabs={TABS.map((label) => ({ key: label, label, count: <Skeleton className="inline-block h-3 w-3" /> }))}
        />

        <div className="space-y-[14px] rounded-xl border border-border bg-card p-5">
          <div className="overflow-x-auto">
            <div className="min-w-[1010px]">
              <div className={cn("flex items-center", TABLE_HEAD_ROW)}>
                {COLUMNS.map((col) => (
                  <div key={col.header} className={col.className}>
                    {col.header}
                  </div>
                ))}
              </div>
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className={cn("flex items-center last:border-0", TABLE_ROW)}>
                  {COLUMNS.map((col) => (
                    <div key={col.header} className={cn(CELL, col.className)}>
                      <Skeleton className="h-4 w-3/4" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-8 w-32" />
          </div>

          <p className="rounded-lg bg-secondary px-3 py-2.5 text-xs text-muted-foreground">
            Lifecycle stage is calculated from orders: New = no order, First order = 1, Repeat = 2+, At
            risk = no order in 60 days, Lost = no order in 120 days.
          </p>
        </div>
      </div>
    </div>
  );
}
