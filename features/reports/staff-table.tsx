"use client";

import { RowLink } from "@/components/shared/row-link";
import { SortableHead } from "@/components/shared/table-controls/sortable-head";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import {
  NoMatches,
  TableToolbar,
  useTableState,
} from "@/components/shared/table-controls/use-table-state";
import { ticketsHref } from "@/features/tickets/ticket-params";
import type { ColumnDef } from "@/lib/table/sort-filter";
import { cn } from "@/lib/utils";

import { formatStars } from "./format-stars";
import type { StaffLoad } from "./ticket-report";

const COLUMNS: (ColumnDef<StaffLoad> & { right?: boolean })[] = [
  { key: "name", label: "Staff member", sortValue: (s) => s.name, searchText: (s) => s.name },
  { key: "open", label: "Open now", sortValue: (s) => s.open, right: true },
  { key: "resolved", label: "Resolved", sortValue: (s) => s.resolved, right: true },
  { key: "rating", label: "Avg rating", sortValue: (s) => s.averageRating, right: true },
];

/** The Ticket report's "By Staff member" table, sorted and searched in the browser. Starts in the server's order. */
export function StaffTable({ staff }: { staff: StaffLoad[] }) {
  const table = useTableState(staff, COLUMNS);

  return (
    <div className="flex flex-col gap-3">
      <TableToolbar state={table} label="Search Staff members" searchLabel="Search Staff members" placeholder="Staff member" />
      {table.rows.length === 0 ? (
        <NoMatches noun="Staff members" onClear={table.clear} />
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {COLUMNS.map((c) => (
                  <SortableHead key={c.key} state={table} columnKey={c.key} align={c.right ? "right" : "left"} className={cn(c.key === "rating" && "pr-0")} />
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.rows.map((s) => (
                <TableRow key={s.id} clickable>
                  <TableCell>
                    <RowLink href={ticketsHref({ tab: "all", page: 1, claimedBy: s.id })} prefetch>{s.name}</RowLink>
                  </TableCell>
                  <TableCell align="right">{s.open}</TableCell>
                  <TableCell align="right">{s.resolved}</TableCell>
                  <TableCell align="right" className="pr-0">{formatStars(s.averageRating)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
