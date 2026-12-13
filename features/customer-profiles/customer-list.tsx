import { TABLE_HEAD_ROW, TABLE_ROW, TABLE_CLICKABLE_ROW } from "@/components/ui/table";
import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { CustomerList, SortKey } from "./customers";
import { SORT_KEYS, STAGES } from "./customers";
import { STAGE_LABELS, type Stage } from "./rules";
import { LiveRow } from "./live-row";
import { StageBadge } from "./stage-badge";
import { CustomerSort } from "./customer-sort";
import { PendingList, StageNavigation } from "./stage-tabs";
import { formatDate, formatPesos } from "./format";
import { formatMobile } from "./mobile";

export interface ListParams {
  search: string;
  /** Undefined shows All. */
  stage?: Stage;
  sort: SortKey;
  direction: "asc" | "desc";
  page: number;
}

/** Column widths follow the design: proportional, so every column shares the card width. */
export const COLUMNS: { key: SortKey | null; header: string; className: string }[] = [
  { key: "name", header: "Customer", className: "min-w-0 flex-[1_1_0%]" },
  { key: "email", header: "Contact", className: "min-w-0 flex-[1_1_0%]" },
  { key: null, header: "Stage", className: "min-w-0 flex-[1_1_0%]" },
  { key: "orders", header: "Orders", className: "min-w-0 flex-[1_1_0%]" },
  { key: "totalSpent", header: "Total spent", className: "min-w-0 flex-[1_1_0%]" },
  { key: "lastOrder", header: "Last order", className: "min-w-0 flex-[1_1_0%]" },
];

function href(params: ListParams, change: Partial<ListParams>): string {
  const next = { ...params, ...change };
  const query = new URLSearchParams();

  if (next.search) query.set("q", next.search);
  if (next.stage) query.set("stage", next.stage);
  query.set("sort", next.sort);
  query.set("dir", next.direction);
  if (next.page > 1) query.set("page", String(next.page));

  return `/customer-profiles?${query}`;
}

/** A cell of the Customers list; the row (`TABLE_ROW`) gives the shared height and line. */
export const CELL = "pr-3";

export function CustomerListView({ list, params }: { list: CustomerList; params: ListParams }) {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <form action="/customer-profiles" className="relative w-full max-w-[24rem]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            name="q"
            defaultValue={params.search}
            placeholder="Search name, email or contact number"
            className="pl-9"
          />
          {params.stage && <input type="hidden" name="stage" value={params.stage} />}
          <input type="hidden" name="sort" value={params.sort} />
          <input type="hidden" name="dir" value={params.direction} />
        </form>
        <CustomerSort
          sort={params.sort}
          direction={params.direction}
          hrefs={Object.fromEntries(SORT_KEYS.flatMap((key) => (["asc", "desc"] as const).map((dir) => [
            `${key}:${dir}`, href(params, { sort: key, direction: dir, page: 1 }),
          ])))}
        />
      </div>

      <StageNavigation
        activeStage={params.stage}
        tabs={[undefined, ...STAGES].map((s) => ({
          stage: s,
          label: s ? STAGE_LABELS[s] : "All",
          count: s ? list.stageCounts[s] : STAGES.reduce((sum, t) => sum + list.stageCounts[t], 0),
          href: href(params, { stage: s, page: 1 }),
        }))}
      >
      <div className="space-y-[14px] rounded-xl border border-border bg-card p-5">
        <PendingList>
        {list.rows.length === 0 ? (
          params.search || params.stage
            ? <EmptyState bare title="No Customers match." description="Try other words or another stage." />
            : <EmptyState bare title="No Customers yet." description="Customers appear here once they sign up or you add one." />
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[1010px]">
              <div className={cn("flex items-center", TABLE_HEAD_ROW)}>
                {COLUMNS.map((col) => {
                  if (!col.key) {
                    return (
                      <div key="stage" className={cn(col.className)}>
                        {col.header}
                      </div>
                    );
                  }

                  const active = params.sort === col.key;
                  const direction = active && params.direction === "desc" ? "asc" : "desc";

                  return (
                    <div key={col.key} className={cn(col.className)}>
                      <Link
                        href={href(params, { sort: col.key, direction, page: 1 })}
                        className="inline-flex items-center gap-1"
                      >
                        {col.header}
                        {active &&
                          (params.direction === "asc" ? (
                            <ArrowUp className="size-3" />
                          ) : (
                            <ArrowDown className="size-3" />
                          ))}
                      </Link>
                    </div>
                  );
                })}
              </div>
              {list.rows.map((row) => (
                <LiveRow
                  key={row.id}
                  customerId={row.id}
                  className={cn("flex items-center last:border-0", TABLE_CLICKABLE_ROW, TABLE_ROW)}
                >
                  <div className={cn(CELL, COLUMNS[0].className, "flex items-center gap-2 font-medium text-[#5b2a86]")}>
                    <Link href={`/customer-profiles/${encodeURIComponent(row.id)}`} className="truncate after:absolute after:inset-0">
                      {row.name}
                    </Link>
                  </div>
                  <div className={cn(CELL, COLUMNS[1].className, "truncate")}>
                    {row.email ? `${row.email} · ${formatMobile(row.contactNumber)}` : formatMobile(row.contactNumber)}
                  </div>
                  <div className={cn(COLUMNS[2].className)}>
                    <StageBadge stage={row.stage} />
                  </div>
                  <div className={cn(CELL, COLUMNS[3].className)}>{row.orders}</div>
                  <div className={cn(CELL, COLUMNS[4].className)}>{formatPesos(row.totalSpent)}</div>
                  <div className={cn(CELL, COLUMNS[5].className)}>
                    {row.lastOrder ? formatDate(row.lastOrder) : "No orders yet"}
                  </div>
                </LiveRow>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            {list.matching === 0
              ? "No profiles"
              : `Showing ${(list.page - 1) * list.pageSize + 1}–${Math.min(
                  list.page * list.pageSize,
                  list.matching,
                )} of ${list.matching} profiles`}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild={list.page > 1} disabled={list.page <= 1}>
              {list.page > 1 ? (
                <Link aria-label="Previous page" href={href(params, { page: list.page - 1 })}>
                  <ChevronLeft className="size-4" />
                </Link>
              ) : (
                <ChevronLeft className="size-4" />
              )}
            </Button>
            <span className="text-sm font-medium">
              {list.page} / {list.totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              asChild={list.page < list.totalPages}
              disabled={list.page >= list.totalPages}
            >
              {list.page < list.totalPages ? (
                <Link aria-label="Next page" href={href(params, { page: list.page + 1 })}>
                  <ChevronRight className="size-4" />
                </Link>
              ) : (
                <ChevronRight className="size-4" />
              )}
            </Button>
          </div>
        </div>

        <p className="rounded-lg bg-secondary px-3 py-2.5 text-xs text-muted-foreground">
          Lifecycle stage is calculated from orders: New = no order, First order = 1, Repeat = 2+, At
          risk = no order in 60 days, Lost = no order in 120 days.
        </p>
        </PendingList>
      </div>
      </StageNavigation>
    </div>
  );
}
