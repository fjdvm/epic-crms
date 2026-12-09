"use client";

import { TABLE_HEAD_ROW, TABLE_ROW, TABLE_CLICKABLE_ROW } from "@/components/ui/table";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { useMemo, useOptimistic } from "react";

import {
  NoMatches,
  StateSortHeader,
  stateAriaSort,
  TableToolbar,
  useTableState,
} from "@/components/shared/table-controls/use-table-state";
import { formatDate, formatPesos } from "@/features/customer-profiles/format";
import { PRIORITY, PRIORITY_SORT } from "@/components/shared/table-controls/sort-menu";
import { rankThenOldest, type ColumnDef } from "@/lib/table/sort-filter";
import { cn } from "@/lib/utils";

import { CELL, COLUMNS, HEAD, ROW } from "./order-layout";
import type { ListCodFlags, ListFailedDeliveryFlags } from "./order-list";
import { flagText } from "./failed-delivery";
import type { OrderRow } from "./orders";
import { ABOVE_ROW_LINK } from "@/components/shared/row-link";

import type { MoveStatus } from "./fulfilment-moves";
import { PHASE_LABELS, phaseOf, type OrderPhase } from "./order-phase";
import { UnreachableBadge } from "./unreachable-badge";
import { PaymentPill } from "./status-pill";
import { StatusMoveButton } from "./status-move";

function itemsText(row: OrderRow): string {
  return row.lines.map((l) => `${l.product} ×${l.quantity}`).join(", ");
}

function columns(statusOrder: readonly OrderPhase[]): ColumnDef<OrderRow>[] {
  return [
    { key: "order", label: "Order", sortValue: (r) => r.id, searchText: (r) => `#${r.id}` },
    { key: "date", label: "Date", sortValue: (r) => new Date(r.createdAt) },
    { key: "customer", label: "Customer", sortValue: (r) => r.customerName, searchText: (r) => r.customerName },
    {
      key: "items",
      label: "Items",
      sortValue: (r) => r.lines.reduce((sum, l) => sum + l.quantity, 0),
      searchText: itemsText,
    },
    { key: "total", label: "Total", sortValue: (r) => r.total },
    {
      key: "payment",
      label: "Payment",
      sortValue: (r) => r.paymentLabel,
      filter: {
        label: "Payment",
        options: ["Paid", "Unpaid", "Cancelled"].map((v) => ({ value: v, label: v })),
        value: (r) => r.paymentLabel,
      },
    },
    {
      key: "status",
      label: "Status",
      sortValue: (r) => statusOrder.indexOf(phaseOf(r)),
      filter: {
        label: "Status",
        options: statusOrder.map((s) => ({ value: s, label: PHASE_LABELS[s] })),
        value: (r) => phaseOf(r),
      },
    },
  ];
}

/**
 * The Orders on this page, sorted and filtered in the browser: a click on a heading or a filter shows at once,
 * with no trip to the server. Starts in the order the server sent (newest first).
 */
export function OrderTable({
  rows,
  codFlags,
  failedDeliveryFlags = {},
  statusOrder,
  canMove = false,
  tabs,
  empty,
  footer,
}: {
  rows: OrderRow[];
  codFlags: ListCodFlags;
  /** A failed delivery the row's Customer caused on another Order; a badge for Staff and Managers (2026-12-07). */
  failedDeliveryFlags?: ListFailedDeliveryFlags;
  /** The phases, in the order an Order moves through them. */
  statusOrder: readonly OrderPhase[];
  /** True for people holding the Fulfilment Module: each status is then a button that moves the Order on. */
  canMove?: boolean;
  /** The tab bar, shown under the search and filters as on Customers. */
  tabs?: React.ReactNode;
  /** Shown in the card when the tab has no Orders at all. */
  empty?: React.ReactNode;
  /** Under the table, inside its card (the pages). */
  footer?: React.ReactNode;
}) {
  const defs = useMemo(() => columns(statusOrder), [statusOrder]);
  // A confirmed move shows at once; React rolls it back if the server refuses, and the dialog says why.
  const [shown, move] = useOptimistic(rows, (current, { id, status }: { id: number; status: MoveStatus }) =>
    current.map((r) => (r.id === id ? { ...r, status, saving: true } : r)),
  );
  const sorts = useMemo<ColumnDef<OrderRow>[]>(() => [{
    key: PRIORITY,
    label: "Priority",
    // Earliest phase first (it needs someone next), cancelled last; oldest first within a phase.
    sortValue: (r) => rankThenOldest(statusOrder.indexOf(phaseOf(r)), r.createdAt),
  }], [statusOrder]);
  const table = useTableState(shown, defs, { sorts, initialSort: PRIORITY_SORT });

  return (
    <>
      <TableToolbar
        state={table}
        label="Search and filter Orders"
        searchLabel="Search Orders"
        placeholder="Order no., customer or product"
        split
      />
      {tabs}
      <div className="flex min-h-0 flex-1 flex-col gap-[14px] rounded-xl border border-[#e6e1ee] bg-white p-5">
      {rows.length === 0 && empty ? (
        empty
      ) : table.rows.length === 0 ? (
        <NoMatches noun="Orders" onClear={table.clear} />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="min-w-[860px]">
            <div
              role="row"
              className={cn(
                ROW,
                TABLE_HEAD_ROW,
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
                data-order-row
                className={cn(ROW, TABLE_CLICKABLE_ROW, TABLE_ROW)}
              >
                <div className={cn(CELL, COLUMNS[0].className, "font-medium text-[#5b2a86]")}>
                  <Link href={`/orders/${row.id}`} className="after:absolute after:inset-0">
                    #{row.id}
                  </Link>
                </div>
                <div className={cn(CELL, COLUMNS[1].className)}>{formatDate(row.createdAt)}</div>
                <div className={cn(CELL, COLUMNS[2].className)}>
                  <div className="flex min-w-0 flex-col items-start gap-1 pr-3">
                    <span className="max-w-full truncate">{row.customerName}</span>
                    {failedDeliveryFlags[row.id] && (
                      <span
                        data-testid={`failed-delivery-flag-${row.id}`}
                        title={flagText(failedDeliveryFlags[row.id])}
                        className="flex max-w-full items-start gap-1 text-[11px] leading-tight text-[#8a5a00]"
                      >
                        <AlertTriangle aria-hidden className="mt-px size-3 shrink-0" />
                        <span className="truncate">{flagText(failedDeliveryFlags[row.id])}</span>
                      </span>
                    )}
                  </div>
                </div>
                <div className={cn(CELL, COLUMNS[3].className)}>
                  <span className="truncate pr-3">{itemsText(row)}</span>
                </div>
                <div className={cn(CELL, COLUMNS[4].className)}>{formatPesos(row.total)}</div>
                <div className={cn(CELL, COLUMNS[5].className)}>
                  <div className="flex min-w-0 flex-col items-start gap-1">
                    <PaymentPill label={row.paymentLabel} />
                    <UnreachableBadge order={row} />
                    {(codFlags[row.id] ?? []).length > 0 && (
                      <ul
                        data-testid={`cod-flags-${row.id}`}
                        aria-label={`Cash on Delivery flags for Order #${row.id}`}
                        className="space-y-0.5 text-[11px] leading-tight text-[#8a5a00]"
                      >
                        {codFlags[row.id].map((f) => (
                          <li key={f.rule} className="flex items-start gap-1">
                            <AlertTriangle aria-hidden className="mt-px size-3 shrink-0" />
                            {f.label}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
                <div className={cn(CELL, COLUMNS[6].className)}>
                  <span className={ABOVE_ROW_LINK}>
                    <StatusMoveButton
                      order={{ id: row.id, status: row.status, paymentMethod: row.paymentMethod, total: row.amountDue ?? row.total, failedOpen: row.failedOpen, lalamoveLive: row.lalamoveLive, trackingUrl: row.trackingUrl, saving: row.saving }}
                      canMove={canMove}
                      size="pill"
                      onMove={(status) => move({ id: row.id, status })}
                    />
                  </span>
                  {row.cancelRequested && (
                    <span className="ml-1.5 rounded-full bg-[#fdf1d8] px-2 py-0.5 text-[11px] font-medium text-[#8a5a00]">
                      Cancel requested
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {footer}
      </div>
    </>
  );
}
