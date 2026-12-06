import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { StatusTabs } from "@/components/shared/status-tabs";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ORDER_PHASES, PHASE_LABELS } from "./order-phase";
import { ORDER_TABS, type OrderList, type OrderTab } from "./orders";
import { OrderTable } from "./order-table";
import { href, ViewToggle, type OrderListParams } from "./order-view-toggle";
import type { FailedDeliveryFlag } from "./failed-delivery";

export type { OrderListParams, OrderView } from "./order-view-toggle";

export { CELL, COLUMNS, HEAD, ROW } from "./order-layout";

export const TAB_LABELS: Record<OrderTab, string> = {
  ...PHASE_LABELS,
  returns: "Returns",
  all: "All",
  "cancel-requests": "Cancel requests",
};

const PHASE_ORDER = ORDER_PHASES.map(({ key }) => key);

/**
 * The tab bar. Shared with the loading skeleton so the active tab is highlighted, and every tab
 * clickable, before the data arrives. Links prefetch the whole tab, so a tab is usually already there when clicked.
 */
export function TabNav({ params, count }: { params: OrderListParams; count: (tab: OrderTab) => React.ReactNode }) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <StatusTabs
        label="Order tabs"
        className="min-w-0 flex-1"
        active={params.tab}
        tabs={ORDER_TABS.map((tab) => ({ key: tab, label: TAB_LABELS[tab], count: count(tab), href: href(params, { tab, page: 1 }) }))}
        actions={
          // Not a phase: the Orders whose Customer asked to cancel, waiting for a person (the Dashboard links here too).
          <Link
            href={href(params, { tab: params.tab === "cancel-requests" ? "all" : "cancel-requests", page: 1 })}
            prefetch
            aria-current={params.tab === "cancel-requests" ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
              params.tab === "cancel-requests" ? "border-[#5b2a86] bg-[#5b2a86] text-white" : "border-[#e6e1ee] bg-white text-[#8a5a00]",
            )}
          >
            Cancel requests {count("cancel-requests")}
          </Link>
        }
      />
      <ViewToggle params={params} />
    </div>
  );
}

/** Which Cash on Delivery rules fired, by Order number. Only Staff and Managers are given it; rules only, never a score. */
export type ListCodFlags = Readonly<Record<number, readonly { rule: string; label: string }[]>>;

/** Each row's flag for a failed delivery its Customer caused on another Order, by Order id (2026-12-07). */
export type ListFailedDeliveryFlags = Readonly<Record<number, FailedDeliveryFlag>>;

export function OrderListView({ list, params, codFlags = {}, failedDeliveryFlags = {}, canMove = false }: { list: OrderList; params: OrderListParams; codFlags?: ListCodFlags; failedDeliveryFlags?: ListFailedDeliveryFlags; canMove?: boolean }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <TabNav params={params} count={(tab) => list.counts[tab]} />

      <div className="flex min-h-0 flex-1 flex-col gap-[14px] rounded-xl border border-[#e6e1ee] bg-white p-5">
        {list.rows.length === 0 ? (
          <EmptyState bare title="No Orders here." description="Nothing in this tab right now. Try another tab." />
        ) : (
          <OrderTable rows={list.rows} codFlags={codFlags} failedDeliveryFlags={failedDeliveryFlags} statusOrder={PHASE_ORDER} canMove={canMove} />
        )}
        {list.totalPages > 1 && (
          <div className="flex shrink-0 items-center justify-between text-sm text-muted-foreground">
            <span>
              Page {list.page} of {list.totalPages}
            </span>
            <div className="flex gap-2">
              {list.page > 1 && (
                <Button asChild variant="outline" size="sm">
                  <Link href={href(params, { page: list.page - 1 })}>
                    <ChevronLeft className="size-4" /> Previous
                  </Link>
                </Button>
              )}
              {list.page < list.totalPages && (
                <Button asChild variant="outline" size="sm">
                  <Link href={href(params, { page: list.page + 1 })}>
                    Next <ChevronRight className="size-4" />
                  </Link>
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
