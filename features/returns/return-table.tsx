"use client";

import { TABLE_HEAD_ROW, TABLE_ROW } from "@/components/ui/table";
import Link from "next/link";

import { ABOVE_ROW_LINK, CLICKABLE_ROW, RowLink } from "@/components/shared/row-link";
import {
  NoMatches,
  StateSortHeader,
  stateAriaSort,
  TableToolbar,
  useTableState,
} from "@/components/shared/table-controls/use-table-state";
import { formatDate } from "@/features/customer-profiles/format";
import { orderLabel } from "@/features/customer-profiles/rules";
import { Pill } from "@/features/tickets/pill";
import { PRIORITY_SORT } from "@/components/shared/table-controls/sort-menu";
import type { ColumnDef } from "@/lib/table/sort-filter";
import { cn } from "@/lib/utils";

import { returnAnchor } from "./anchor";
import { returnDisplayLabel } from "./outcome";
import { ReturnFlagLegend, ReturnFlagNotes } from "./return-flag-notes";
import type { ReturnFlag } from "./return-flags";
import { CELL, COLUMNS, HEAD, ROW } from "./return-layout";
import type { ReturnRow } from "./returns";
import { RETURN_SORTS, STATUS_PILLS } from "./returns-table";

const itemsText = (r: ReturnRow) => r.items.map((i) => `${i.product} ×${i.quantity}`).join(", ");
/** Refund-only since 2026-12-06: an undecided Return reads Refund whatever an older request preferred. */
const resolutionText = (r: ReturnRow) => orderLabel(r.finalResolution ?? "refund");
const statusText = (r: ReturnRow) => r.statusLabel ?? returnDisplayLabel(r.status, r.goodsRequired, r.replacement);
/** What the refund request is for: a Return, or a paid Order cancelled before or after dispatch. */
export const TYPE_LABELS = { return: "Return", "cancelled-order": "Cancelled order", "cancelled-delivery": "Cancelled delivery" } as const;
const typeText = (r: ReturnRow) => TYPE_LABELS[r.kind ?? "return"];
/** Where the row opens: a Return's own page, or the cancelled Order, where its cancellation is decided and settled. */
const rowHref = (r: ReturnRow) => r.href ?? `/refund-requests/${r.id}`;

const COLUMN_DEFS: ColumnDef<ReturnRow>[] = [
  { key: "return", label: "Return", sortValue: (r) => r.number, searchText: (r) => r.number },
  { key: "type", label: "Type", sortValue: typeText, searchText: (r) => `${typeText(r)} ${r.reason ?? ""}`, filter: { label: "Type", value: typeText } },
  { key: "customer", label: "Customer", sortValue: (r) => r.customer.name, searchText: (r) => r.customer.name },
  { key: "order", label: "Order", sortValue: (r) => r.orderId, searchText: (r) => `#${r.orderId}` },
  {
    key: "items",
    label: "Items",
    sortValue: (r) => r.items.reduce((sum, i) => sum + i.quantity, 0),
    searchText: itemsText,
  },
  {
    key: "resolution",
    label: "Resolution",
    sortValue: resolutionText,
    filter: { label: "Resolution", value: resolutionText },
  },
  { key: "status", label: "Status", sortValue: statusText, filter: { label: "Status", value: statusText } },
  { key: "requested", label: "Requested", sortValue: (r) => new Date(r.requestedAt) },
];

/** The Returns on this page, sorted and filtered in the browser. Starts in the order the server sent. */
export function ReturnTable({ rows, flags, tabs, empty, footer }: {
  rows: ReturnRow[];
  flags?: Map<number, ReturnFlag[]>;
  /** The tab bar, shown under the search and filters as on Customers. */
  tabs?: React.ReactNode;
  /** Shown in the card when the tab has no Returns at all. */
  empty?: React.ReactNode;
  /** Under the table, inside its card (the pages). */
  footer?: React.ReactNode;
}) {
  const table = useTableState(rows, COLUMN_DEFS, { sorts: RETURN_SORTS, initialSort: PRIORITY_SORT });

  return (
    <>
      <TableToolbar
        state={table}
        label="Search and filter Returns"
        searchLabel="Search Returns"
        placeholder="Return no., customer, order or product"
        split
      />
      {tabs}
      <div className="flex min-h-0 flex-1 flex-col gap-[14px] rounded-xl border border-[#e6e1ee] bg-white p-5">
      {rows.length === 0 && empty ? (
        empty
      ) : table.rows.length === 0 ? (
        <NoMatches noun="Returns" onClear={table.clear} />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="min-w-[760px]">
            <div
              data-return-head
              role="row"
              className={cn(
                ROW,
                TABLE_HEAD_ROW,
                // Above the rows' own links (z-10), so nothing scrolls through the header.
                "z-20",
              )}
            >
              {COLUMNS.map((col) => (
                <div
                  key={col.key}
                  role="columnheader"
                  aria-sort={stateAriaSort(table, col.key)}
                  className={cn(HEAD, col.className)}
                >
                  <StateSortHeader state={table} columnKey={col.key} align={col.align} />
                </div>
              ))}
            </div>
            {table.rows.map((row) => (
              <div
                key={row.id}
                id={returnAnchor(row.id)}
                data-return-row
                className={cn(CLICKABLE_ROW, ROW, TABLE_ROW, "scroll-mt-10")}
              >
                <div className={cn(CELL, COLUMNS[0].className, "items-center gap-2 font-medium text-[#5b2a86]")}>
                  <RowLink href={rowHref(row)} className="hover:underline">
                    {row.number}
                  </RowLink>
                  <div className={cn(ABOVE_ROW_LINK, "inline-flex")}>
                    <ReturnFlagNotes flags={flags?.get(row.id)} compact />
                  </div>
                </div>
                <div className={cn(CELL, COLUMNS[1].className, "flex-col")}>
                  <span className="truncate pr-3">{typeText(row)}</span>
                  {row.kind && row.kind !== "return" && (row.reasonLabel ?? row.reason) && (
                    <span className="truncate pr-3 text-xs text-[#6e6680]" title={row.reason ?? undefined}>{row.reasonLabel ?? row.reason}</span>
                  )}
                </div>
                <div className={cn(CELL, COLUMNS[2].className)}>
                  <span className="truncate pr-3">{row.customer.name}</span>
                </div>
                <div className={cn(CELL, COLUMNS[3].className)}>
                  <Link href={`/orders/${row.orderId}`} className={cn(ABOVE_ROW_LINK, "text-[#5b2a86]")}>
                    #{row.orderId}
                  </Link>
                </div>
                <div className={cn(CELL, COLUMNS[4].className)}>
                  <span className="truncate pr-3">{itemsText(row)}</span>
                </div>
                <div className={cn(CELL, COLUMNS[5].className)}>{resolutionText(row)}</div>
                <div className={cn(CELL, COLUMNS[6].className)}>
                  <Pill className={STATUS_PILLS[row.status]}>{statusText(row)}</Pill>
                </div>
                <div className={cn(CELL, COLUMNS[7].className)}>{formatDate(row.requestedAt)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {rows.length > 0 && <ReturnFlagLegend />}
      {footer}
      </div>
    </>
  );
}
