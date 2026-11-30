"use client";

import { EmptyState } from "@/components/shared/empty-state";
import { CLICKABLE_ROW, RowLink } from "@/components/shared/row-link";
import {
  NoMatches,
  StateSortHeader,
  stateAriaSort,
  TableToolbar,
  useTableState,
} from "@/components/shared/table-controls/use-table-state";
import { formatPesos } from "@/features/customer-profiles/format";
import type { ColumnDef } from "@/lib/table/sort-filter";
import { cn } from "@/lib/utils";

import { LEDGER_STATUS_LABELS, LEDGER_TYPE_LABELS, type LedgerEntry, type LedgerStatus, type LedgerView } from "./transactions-ledger";

const when = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

/** "30 Nov 2026, 04:17 PM", Philippine time. */
export const formatWhen = (date: Date) => when.format(date);

const COLUMNS: ColumnDef<LedgerEntry>[] = [
  { key: "created", label: "Created", sortValue: (e) => e.createdAt.getTime() },
  {
    key: "status", label: "Status", sortValue: (e) => e.status,
    filter: { label: "Status", value: (e) => LEDGER_STATUS_LABELS[e.status] },
  },
  { key: "amount", label: "Amount", sortValue: (e) => e.amount },
  {
    key: "type", label: "Type", sortValue: (e) => LEDGER_TYPE_LABELS[e.type],
    filter: { label: "Type", value: (e) => LEDGER_TYPE_LABELS[e.type] },
  },
  { key: "channel", label: "Channel", sortValue: (e) => e.channel, searchText: (e) => e.channel },
  { key: "reference", label: "Reference", sortValue: (e) => e.reference, searchText: (e) => `${e.reference} ${e.orderId ? `#${e.orderId}` : ""}` },
];

const GRID = "grid grid-cols-[minmax(170px,1.3fr)_minmax(100px,0.8fr)_minmax(120px,1fr)_minmax(130px,1fr)_minmax(120px,1fr)_minmax(180px,1.6fr)]";
const HEAD = "flex min-w-0 items-start overflow-clip";
const CELL = "flex min-w-0 items-center overflow-clip text-sm leading-[normal] text-[#1f1a2e]";

const STATUS_STYLE: Record<LedgerStatus, string> = {
  successful: "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]",
  pending: "border-[#fde68a] bg-[#fffbeb] text-[#8a5a00]",
  failed: "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]",
};

function Line({ entry }: { entry: LedgerEntry }) {
  return (
    <div data-ledger-row className={cn(GRID, entry.orderId && CLICKABLE_ROW, "items-center border-b border-[#efebf4] px-2 py-2.5")}>
      <div className={CELL}>{formatWhen(entry.createdAt)}</div>
      <div className={CELL}>
        <span className={cn("rounded-md border px-1.5 py-0.5 text-xs font-medium", STATUS_STYLE[entry.status])}>{LEDGER_STATUS_LABELS[entry.status]}</span>
      </div>
      <div className={cn(CELL, "tabular-nums")}>{formatPesos(entry.amount)}</div>
      <div className={CELL}>{LEDGER_TYPE_LABELS[entry.type]}</div>
      <div className={CELL}><span className="truncate">{entry.channel}</span></div>
      <div className={CELL}>
        {entry.orderId
          ? <RowLink href={`/orders/${entry.orderId}`} className="truncate font-medium text-[#5b2a86]">{entry.reference}</RowLink>
          : <span className="truncate">{entry.reference}</span>}
      </div>
    </div>
  );
}

/** The All transactions tab: Xendit's ledger and COD collections in one read-only list. */
export function TransactionsTable({ ledger, aside }: { ledger: LedgerView; aside: React.ReactNode }) {
  const table = useTableState(ledger.entries, COLUMNS, { initialSort: { key: "created", dir: "desc" } });
  const shown = table.rows;

  return (
    <>
      <TableToolbar state={table} label="Search and filter transactions" searchLabel="Search transactions" placeholder="Reference, Order no. or channel" />
      <div className="flex min-h-0 flex-1 gap-4">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-xl border border-[#e6e1ee] bg-white">
          {ledger.xendit === null && (
            <p role="alert" className="border-b border-[#efebf4] bg-[#fffbeb] px-5 py-2.5 text-[13px] text-[#8a5a00]">
              Xendit could not be reached, so online payments, top-ups and refunds are missing. Reload to try again.
            </p>
          )}
          {!ledger.codRead && (
            <p role="alert" className="border-b border-[#efebf4] bg-[#fffbeb] px-5 py-2.5 text-[13px] text-[#8a5a00]">
              Cash on Delivery collections could not be read. Reload to try again.
            </p>
          )}
          {ledger.xendit?.truncated && (
            <p role="note" className="border-b border-[#efebf4] px-5 py-2.5 text-[13px] text-[#6e6680]">
              Showing the newest 500 Xendit transactions; choose a shorter period to see the rest.
            </p>
          )}
          {ledger.entries.length === 0 ? (
            <EmptyState bare title="No transactions in this period." description="Online payments, Cash on Delivery collected and top-ups appear here." />
          ) : shown.length === 0 ? (
            <NoMatches noun="transactions" onClear={table.clear} />
          ) : (
            <div className="min-w-[860px] px-5 pb-5">
              <div className={cn(GRID, "sticky top-0 z-30 items-center border-b border-[#efebf4] bg-white px-2 pt-6 pb-2 text-xs font-medium leading-[normal] text-[#6e6680]")}>
                {COLUMNS.map((col) => (
                  <div key={col.key} role="columnheader" aria-sort={stateAriaSort(table, col.key)} className={HEAD}>
                    <StateSortHeader state={table} columnKey={col.key} />
                  </div>
                ))}
              </div>
              {shown.map((entry) => <Line key={entry.id} entry={entry} />)}
            </div>
          )}
        </div>
        {aside}
      </div>
    </>
  );
}
