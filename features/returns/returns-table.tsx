"use client";

import Link from "next/link";

import { ABOVE_ROW_LINK, RowLink } from "@/components/shared/row-link";
import { SortableHead } from "@/components/shared/table-controls/sortable-head";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatPesos } from "@/features/customer-profiles/format";
import { PILL, Pill } from "@/features/tickets/pill";

import {
  NoMatches,
  TableToolbar,
  useTableState,
} from "@/components/shared/table-controls/use-table-state";
import { PRIORITY, PRIORITY_SORT } from "@/components/shared/table-controls/sort-menu";
import { rankThenOldest, type ColumnDef } from "@/lib/table/sort-filter";
import { cn } from "@/lib/utils";

import { returnDisplayLabel } from "./outcome";
import type { ReturnRow, ReturnStatus } from "./returns";
import { EmptyState } from "@/components/shared/empty-state";
import { PackageOpen } from "lucide-react";

export const STATUS_PILLS: Record<ReturnStatus, string> = {
  requested: PILL.amber,
  approved: PILL.purple,
  "goods received": PILL.blue,
  refunded: PILL.grey,
  replaced: PILL.grey,
  declined: PILL.red,
  cancelled: PILL.grey,
};


const statusText = (r: ReturnRow) => returnDisplayLabel(r.status, r.goodsRequired, r.replacement);

const RETURN_RANK: Record<ReturnStatus, number> = {
  requested: 0, approved: 1, "goods received": 2, refunded: 3, replaced: 3, declined: 3, cancelled: 3,
};

/** Priority: waiting for a decision, then waiting for the goods, then in QA, then closed; oldest first within. */
export const RETURN_SORTS: ColumnDef<ReturnRow>[] = [
  { key: PRIORITY, label: "Priority", sortValue: (r) => rankThenOldest(RETURN_RANK[r.status] ?? 4, r.requestedAt) },
];

function columns(showOrder: boolean): (ColumnDef<ReturnRow> & { right?: boolean })[] {
  return [
    { key: "return", label: "Return", sortValue: (r) => r.number, searchText: (r) => r.number },
    ...(showOrder
      ? [{ key: "order", label: "Order", sortValue: (r: ReturnRow) => r.orderId, searchText: (r: ReturnRow) => `#${r.orderId}` }]
      : []),
    { key: "status", label: "Status", sortValue: statusText, filter: { label: "Status", value: statusText } },
    { key: "amount", label: "Amount", sortValue: (r) => r.amount, right: true },
    { key: "requested", label: "Requested", sortValue: (r) => new Date(r.requestedAt), right: true },
  ];
}

const WITH_ORDER = columns(true);
const WITHOUT_ORDER = columns(false);

/**
 * A read-only table of Returns: number, status, amount and request date, plus the Order each belongs
 * to when `showOrder` is set. Null means the Returns could not be read, which is not the same as none.
 * It is shown only to someone holding the Returns Module, so each row opens its Return.
 */
export function ReturnsTable({
  returns,
  showOrder = false,
  canOpenOrder = false,
  empty,
}: {
  returns: ReturnRow[] | null;
  showOrder?: boolean;
  /** Staff who may open an Order's detail page get a link to it; others see its number. */
  canOpenOrder?: boolean;
  empty: string;
}) {
  const defs = showOrder ? WITH_ORDER : WITHOUT_ORDER;
  const table = useTableState(returns ?? [], defs, { sorts: RETURN_SORTS, initialSort: PRIORITY_SORT });

  if (returns === null) {
    return <p className="text-sm text-[#6e6680]">Returns could not be loaded. Reload to try again.</p>;
  }
  if (returns.length === 0) return <EmptyState bare icon={PackageOpen} title={empty} description="Returns show here once a Customer asks to send something back." />;

  return (
    <div className="space-y-3">
      <TableToolbar state={table} label="Search and filter Returns" searchLabel="Search Returns" placeholder="Return no. or order" />
      {table.rows.length === 0 ? (
        <NoMatches noun="Returns" onClear={table.clear} />
      ) : (
        <div className="overflow-x-auto">
          <Table className="min-w-max whitespace-nowrap">
            <TableHeader>
              <TableRow>
                {defs.map((c) => (
                  <SortableHead key={c.key} state={table} columnKey={c.key} align={c.right ? "right" : "left"} className={cn(c.key === "amount" && "pr-6", c.key === "requested" && "pr-0")} />
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.rows.map((r) => (
                <TableRow key={r.id} clickable>
                  <TableCell className="font-medium text-[#5b2a86]">
                    <RowLink href={`/refund-requests/${r.id}`}>{r.number}</RowLink>
                  </TableCell>
                  {showOrder && (
                    <TableCell>
                      {canOpenOrder ? (
                        <Link href={`/orders/${r.orderId}`} className={`${ABOVE_ROW_LINK} text-[#5b2a86]`}>
                          #{r.orderId}
                        </Link>
                      ) : (
                        `#${r.orderId}`
                      )}
                    </TableCell>
                  )}
                  <TableCell>
                    <Pill className={STATUS_PILLS[r.status]}>{statusText(r)}</Pill>
                  </TableCell>
                  <TableCell align="right" className="pr-6">{formatPesos(r.amount)}</TableCell>
                  <TableCell align="right" className="pr-0">{formatDate(r.requestedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
