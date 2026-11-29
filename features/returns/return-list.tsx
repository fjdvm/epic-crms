import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { StatusTabs } from "@/components/shared/status-tabs";
import { Button } from "@/components/ui/button";
import { formatPesos } from "@/features/customer-profiles/format";
import { cn } from "@/lib/utils";

import { returnLabel } from "./refund-record";
import type { ReturnFlag } from "./return-flags";
import { RETURN_TABS, type ReturnList, type ReturnStats, type ReturnTab } from "./returns";
import { ReturnTable } from "./return-table";

export { CELL, COLUMNS, HEAD, ROW } from "./return-layout";

export interface ReturnListParams {
  tab: ReturnTab;
  page: number;
}

export const TAB_LABELS: Record<ReturnTab, string> = Object.fromEntries(
  RETURN_TABS.map((t) => [t, returnLabel(t)]),
) as Record<ReturnTab, string>;

export const RATE_CAPTION = "Of Orders delivered this month";
export const STAT_LABELS = ["Open returns", "Return rate", "Refunded this month", "Replaced this month"] as const;

export function StatCard({ label, caption, children }: { label: string; caption?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-[#e6e1ee] bg-white px-5 py-4 leading-[normal]">
      <p className="text-[13px] font-medium text-[#6e6680]">{label}</p>
      <div className="text-2xl font-semibold text-[#1f1a2e]">{children}</div>
      {caption && <p className="text-xs text-[#6e6680]">{caption}</p>}
    </div>
  );
}

function Stats({ stats }: { stats: ReturnStats | null }) {
  const value = (text: string | null) =>
    text ?? <span className="text-base font-medium text-[#6e6680]">Unavailable</span>;
  const rate = stats && `${Number(stats.returnRate.toFixed(1))}%`;

  return (
    <div className="grid shrink-0 grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-4">
      <StatCard label="Open returns">{value(stats && String(stats.openReturns))}</StatCard>
      <StatCard label="Return rate" caption={RATE_CAPTION}>
        {value(rate)}
      </StatCard>
      <StatCard label="Refunded this month">{value(stats && formatPesos(stats.refundedThisMonth))}</StatCard>
      <StatCard label="Replaced this month">{value(stats && String(stats.replacedThisMonth))}</StatCard>
    </div>
  );
}

function href(params: ReturnListParams, change: Partial<ReturnListParams>): string {
  const next = { ...params, ...change };
  const query = new URLSearchParams();

  if (next.tab !== "requested") query.set("tab", next.tab);
  if (next.page > 1) query.set("page", String(next.page));

  const text = query.toString();

  return text ? `/returns?${text}` : "/returns";
}

/**
 * The tab bar. Shared with the loading skeleton so the active tab is highlighted, and every tab
 * clickable, before the data arrives. Links prefetch the whole tab, so a tab is usually already there when clicked.
 */
export function TabNav({ params, count }: { params: ReturnListParams; count: (tab: ReturnTab) => React.ReactNode }) {
  return (
    <StatusTabs
      label="Return tabs"
      active={params.tab}
      tabs={RETURN_TABS.map((tab) => ({ key: tab, label: TAB_LABELS[tab], count: count(tab), href: href(params, { tab, page: 1 }) }))}
    />
  );
}

export function ReturnListView({
  list,
  stats,
  params,
  flags,
}: {
  list: ReturnList;
  stats: ReturnStats | null;
  params: ReturnListParams;
  /** Return flags by Return id; absent when they could not be read. */
  flags?: Map<number, ReturnFlag[]>;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <Stats stats={stats} />

      <TabNav params={params} count={(tab) => list.counts[tab]} />

      <div className="flex min-h-0 flex-1 flex-col gap-[14px] rounded-xl border border-[#e6e1ee] bg-white p-5">
        {list.rows.length === 0 ? (
          <EmptyState bare title={`No ${TAB_LABELS[params.tab]} Returns.`} description="Nothing in this tab right now. Try another tab." />
        ) : (
          <ReturnTable rows={list.rows} flags={flags} />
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
