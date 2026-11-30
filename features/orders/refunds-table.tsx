"use client";

import Link from "next/link";

import { ABOVE_ROW_LINK, CLICKABLE_ROW, RowLink } from "@/components/shared/row-link";
import {
  NoMatches,
  StateSortHeader,
  stateAriaSort,
  TableToolbar,
  useTableState,
} from "@/components/shared/table-controls/use-table-state";
import { formatDate, formatPesos } from "@/features/customer-profiles/format";
import { refundMethodLabel } from "@/features/returns/refund-record";
import type { ColumnDef } from "@/lib/table/sort-filter";
import { cn } from "@/lib/utils";

import type { RefundRow, RefundState } from "./refunds";
import { RefundRowActions } from "./refund-row-actions";
import { EmptyState } from "@/components/shared/empty-state";

const HEAD = "py-1.5 pr-3 text-left text-xs font-medium text-[#6e6680]";
const CELL = "py-[11px] pr-3 text-sm leading-[normal] text-[#1f1a2e]";
/** Money and the last column sit on the right, so the table spans the card edge to edge. */
const RIGHT = "pr-0 text-right";

const methodText = (r: RefundRow) => (r.method ? refundMethodLabel(r.method) : null);

const STATE_LABEL: Record<RefundState, string> = {
  "waiting-destination": "Waiting for the Customer's account", pending: "On its way", succeeded: "Sent", failed: "Failed", "manual-done": "Sent by hand",
};
const STATE_TONE: Record<RefundState, string> = {
  "waiting-destination": "bg-[#fdf1d8] text-[#8a5a00]", pending: "bg-[#eef2ff] text-[#3730a3]", succeeded: "bg-[#e7f6ec] text-[#1e7a3c]",
  failed: "bg-[#fde8e8] text-[#b42318]", "manual-done": "bg-[#e7f6ec] text-[#1e7a3c]",
};
const stateText = (r: RefundRow) => STATE_LABEL[r.status ?? "manual-done"];

const COLUMNS: (ColumnDef<RefundRow> & { right?: boolean })[] = [
  { key: "return", label: "Refund for", sortValue: (r) => r.number, searchText: (r) => r.number },
  { key: "order", label: "Order", sortValue: (r) => r.orderId, searchText: (r) => `#${r.orderId}` },
  { key: "customer", label: "Customer", sortValue: (r) => r.customer, searchText: (r) => r.customer },
  { key: "refunded", label: "Refunded", sortValue: (r) => r.amountInCentavos, right: true },
  { key: "status", label: "Status", sortValue: stateText, filter: { label: "Status", value: stateText } },
  { key: "sentBy", label: "Sent to", sortValue: methodText, filter: { label: "Sent by", value: methodText } },
  { key: "reference", label: "Reference", sortValue: (r) => r.reference, searchText: (r) => r.reference },
  {
    key: "settledBy",
    label: "Approved by",
    sortValue: (r) => r.settledBy,
    filter: { label: "Approved by", value: (r) => r.settledBy },
  },
  { key: "date", label: "Date", sortValue: (r) => new Date(r.refundedAt), right: true },
];

/**
 * The Payments page's record of refunds: what went back to whom, how, and who settled it. Read-only; a refund is settled
 * on its Return by a Manager. Null means the refunds could not be read. A row opens its Return, or its Order for
 * someone without the Returns page. Sorted and filtered in the browser.
 */
export function RefundsTable({ refunds, canOpenReturns, canManage = false }: { refunds: RefundRow[] | null; canOpenReturns: boolean; canManage?: boolean }) {
  const table = useTableState(refunds ?? [], COLUMNS);

  if (refunds === null) return <p className="p-3 text-center text-sm text-[#6e6680]">Refunds could not be loaded. Reload to try again.</p>;
  if (refunds.length === 0) return <EmptyState bare title="No refunds in this period." description="Refunds for Returns and cancelled paid Orders show here." />;

  return (
    <div className="space-y-3">
      <TableToolbar state={table} label="Search and filter refunds" searchLabel="Search refunds" placeholder="Return no., order, customer or reference" />
      {table.rows.length === 0 ? (
        <NoMatches noun="refunds" onClear={table.clear} />
      ) : (
        <table className="w-full min-w-[860px] whitespace-nowrap" aria-label="Refunds">
          <thead className="sticky top-0 bg-white">
            <tr className="border-b border-[#efebf4]">
              {COLUMNS.map((c) => (
                <th key={c.key} aria-sort={stateAriaSort(table, c.key)} className={cn(HEAD, c.right && RIGHT, c.key === "refunded" && "pr-6")}>
                  <StateSortHeader state={table} columnKey={c.key} align={c.right ? "right" : "left"} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r) => (
              <tr key={r.refundId ?? `return-${r.returnId}`} className={`${CLICKABLE_ROW} border-b border-[#efebf4] last:border-0`}>
                <td className={`${CELL} font-medium`}>
                  {canOpenReturns && r.returnId !== null ? <RowLink href={`/returns/${r.returnId}`} prefetch className="text-[#5b2a86]">{r.number}</RowLink> : r.number}
                </td>
                <td className={CELL}>
                  {canOpenReturns && r.returnId !== null
                    ? <Link href={`/orders/${r.orderId}`} prefetch className={`${ABOVE_ROW_LINK} text-[#5b2a86]`}>#{r.orderId}</Link>
                    : <RowLink href={`/orders/${r.orderId}`} prefetch className="text-[#5b2a86]">#{r.orderId}</RowLink>}
                </td>
                <td className={CELL}>{r.customer}</td>
                <td className={cn(CELL, "font-medium", RIGHT, "pr-6")}>{formatPesos(r.amountInCentavos)}</td>
                <td className={CELL}>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATE_TONE[r.status ?? "manual-done"])} title={r.failureReason ?? undefined}>{stateText(r)}</span>
                  {r.failureReason && <span className="mt-1 block max-w-[220px] truncate text-xs text-[#6e6680]" title={r.failureReason}>{r.failureReason}</span>}
                  {canManage && r.refundId && <RefundRowActions refundId={r.refundId} status={r.status ?? "manual-done"} />}
                </td>
                <td className={CELL}>{methodText(r) ?? "–"}</td>
                <td className={CELL}>{r.reference ?? "–"}</td>
                <td className={CELL}>{r.settledBy ?? "–"}</td>
                <td className={cn(CELL, RIGHT)}>{formatDate(r.refundedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
