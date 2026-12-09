"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { ABOVE_ROW_LINK, RowLink } from "@/components/shared/row-link";
import { SortableHead } from "@/components/shared/table-controls/sortable-head";
import { NoMatches, TableToolbar, useTableState } from "@/components/shared/table-controls/use-table-state";
import { Table, TableBody, TableCard, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { formatPesos } from "@/features/customer-profiles/format";
import { PRIORITY } from "@/components/shared/table-controls/sort-menu";
import { rankThenOldest, type ColumnDef } from "@/lib/table/sort-filter";
import { cn } from "@/lib/utils";

import { PaymentMethodLogo } from "./payment-method-logo";
import { RefundRowActions } from "./refund-row-actions";
import { REFUND_STATE_LABEL, REFUND_STATE_TONE, refundState } from "./refund-state";
import { transactionHref } from "./transaction-key";
import {
  formatWhen, LEDGER_METHOD_LABELS, LEDGER_STATUS_LABELS, LEDGER_STATUS_STYLE, LEDGER_TABS, LEDGER_TYPE_LABELS,
  type LedgerEntry, type LedgerTab, type LedgerView,
} from "./transactions-ledger";

export { formatWhen };

export type TransactionsTab = "all" | LedgerTab;

const PILL = "rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap";
/** The Refund tab names a refund by where it stands with Xendit; the other tabs by Xendit's own status. */
const statusText = (e: LedgerEntry, tab: TransactionsTab) =>
  tab === "refund" && e.refund ? REFUND_STATE_LABEL[refundState(e.refund)] : LEDGER_STATUS_LABELS[e.status];
const methodText = (e: LedgerEntry) => LEDGER_METHOD_LABELS[e.method];

type Column = ColumnDef<LedgerEntry> & { align?: "left" | "right" };

const LEDGER_RANK = { failed: 0, pending: 1, successful: 2 } as const;

/** Priority: failed, then pending (oldest first, as they have waited longest), then successful lines newest first. */
const TRANSACTION_SORTS: ColumnDef<LedgerEntry>[] = [{
  key: PRIORITY,
  label: "Priority",
  sortValue: (e) => e.status === "successful"
    ? rankThenOldest(LEDGER_RANK.successful, 1e13 - 1 - e.createdAt.getTime())
    : rankThenOldest(LEDGER_RANK[e.status] ?? 1, e.createdAt),
}];

/** Transactions open newest first; Priority stays in the Sort dropdown. Sorted in the browser. */
const NEWEST_FIRST = { key: "created", dir: "desc" } as const;

/** Which columns each tab shows; every column sorts, and the status and method ones filter. */
function columns(tab: TransactionsTab): Column[] {
  const created: Column = { key: "created", label: "Created", sortValue: (e) => e.createdAt.getTime() };
  const status: Column = {
    key: "status", label: "Status", sortValue: (e) => statusText(e, tab),
    filter: { label: "Status", value: (e) => statusText(e, tab) },
  };
  const amount: Column = { key: "amount", label: "Amount", sortValue: (e) => e.amount, align: "right" };
  const type: Column = {
    key: "type", label: "Type", sortValue: (e) => LEDGER_TYPE_LABELS[e.type],
    filter: { label: "Type", value: (e) => LEDGER_TYPE_LABELS[e.type] },
  };
  const method: Column = {
    key: "method", label: "Method", sortValue: (e) => e.channel, searchText: (e) => e.channel,
    ...(tab === "all" || tab === "payment" ? { filter: { label: "Method", value: methodText } } : {}),
  };
  const reference: Column = {
    key: "reference", label: "Reference", sortValue: (e) => e.reference,
    searchText: (e) => `${e.reference} ${e.orderId ? `#${e.orderId}` : ""}`,
  };
  if (tab === "refund") {
    return [
      created, status, amount,
      { key: "refundFor", label: "Refund for", sortValue: (e) => e.refund?.number ?? null, searchText: (e) => e.refund?.number },
      { key: "customer", label: "Customer", sortValue: (e) => e.refund?.customer ?? null, searchText: (e) => e.refund?.customer },
      method,
      { key: "approvedBy", label: "Approved by", sortValue: (e) => e.refund?.settledBy ?? null, filter: { label: "Approved by", value: (e) => e.refund?.settledBy } },
      reference,
    ];
  }
  return tab === "payment" || tab === "payout" ? [created, status, amount, method, reference] : [created, status, amount, type, method, reference];
}

/** Every line, whatever its type, opens its own transaction page; the Order or Return is linked from there. */
const lineHref = (e: LedgerEntry): string => transactionHref(e.id);

function RefundFor({ entry, canOpenReturns }: { entry: LedgerEntry; canOpenReturns: boolean }) {
  const r = entry.refund;
  if (!r) return <>–</>;
  const target = canOpenReturns && r.returnId !== null ? `/refund-requests/${r.returnId}` : `/orders/${r.orderId}`;
  return (
    <Link href={target} className={cn(ABOVE_ROW_LINK, "font-medium text-[#5b2a86]")}>{r.number}</Link>
  );
}

function Cell({ column, entry, tab, canOpenReturns, canManage }: {
  column: Column; entry: LedgerEntry; tab: TransactionsTab; canOpenReturns: boolean; canManage: boolean;
}) {
  switch (column.key) {
    case "created":
      return <>{formatWhen(entry.createdAt)}</>;
    case "status": {
      const refund = tab === "refund" ? entry.refund : undefined;
      const tone = refund ? REFUND_STATE_TONE[refundState(refund)] : LEDGER_STATUS_STYLE[entry.status];
      return (
        <div className="flex flex-col items-start">
          <span className={cn(PILL, tone)} title={refund?.failureReason ?? undefined}>{statusText(entry, tab)}</span>
          {refund?.failureReason && <span className="mt-1 block max-w-[220px] truncate text-xs text-[#6e6680]" title={refund.failureReason}>{refund.failureReason}</span>}
          {refund && canManage && refund.refundId && (
            <span className={ABOVE_ROW_LINK}><RefundRowActions refundId={refund.refundId} status={refundState(refund)} rail={refund.rail} /></span>
          )}
        </div>
      );
    }
    case "amount":
      return <>{formatPesos(entry.amount)}</>;
    case "type":
      return <>{LEDGER_TYPE_LABELS[entry.type]}</>;
    case "method":
      return <PaymentMethodLogo method={entry.method} logo={entry.logo} label={entry.channel} />;
    case "refundFor":
      return <RefundFor entry={entry} canOpenReturns={canOpenReturns} />;
    case "customer":
      return <span className="truncate">{entry.refund?.customer ?? "–"}</span>;
    case "approvedBy":
      return <>{entry.refund?.settledBy ?? "–"}</>;
    case "reference":
      return (
        <RowLink href={lineHref(entry)} className="block max-w-[260px] truncate font-medium text-[#5b2a86]">
          {entry.reference}
        </RowLink>
      );
    default:
      return null;
  }
}

const EMPTY: Record<TransactionsTab, string> = {
  all: "No transactions in this period.",
  ...Object.fromEntries(LEDGER_TABS.map((t) => [t.key, t.empty])) as Record<LedgerTab, string>,
};

const HINT: Record<TransactionsTab, string> = {
  all: "Payments, refunds and the lines saved from Xendit appear here for the chosen period.",
  payment: "Online payments through Xendit and Cash on Delivery, collected or still to collect, appear here.",
  payout: "Money Xendit sent out of the shop's balance appears here.",
  refund: "Refunds for Returns and cancelled paid Orders appear here once a Manager approves them.",
  other: "Top-ups and any other Xendit lines appear here.",
};

/** One tab of the Transactions page: its lines, in the shared table look, with search, status and method filters. */
export function TransactionsTable({ tab, entries, ledger, refundsRead, canOpenReturns, canManage, aside, tabs }: {
  tab: TransactionsTab;
  entries: LedgerEntry[];
  ledger: LedgerView;
  /** False when the refunds could not be read: the Refund tab says so. */
  refundsRead: boolean;
  canOpenReturns: boolean;
  canManage: boolean;
  aside: React.ReactNode;
  /** The tab bar, shown under the search and filters as on Customers. */
  tabs?: React.ReactNode;
}) {
  const defs = useMemo(() => columns(tab), [tab]);
  const table = useTableState(entries, defs, { sorts: TRANSACTION_SORTS, initialSort: NEWEST_FIRST, dateKey: "created" });
  // Each tab has its own columns, so a new tab drops the filters and sort; the search, above the tabs, stays.
  const [tableTab, setTableTab] = useState(tab);
  if (tableTab !== tab) {
    setTableTab(tab);
    for (const key of Object.keys(table.filters)) table.setFilter(key, []);
    table.setSort(table.defaultSort);
  }
  const shown = table.rows;

  const notices = (
    <>
      {ledger.xenditStale && (
        <p role="note" className="border-b border-[#efebf4] bg-[#fffbeb] px-5 py-2.5 text-[13px] text-[#8a5a00]">
          Paid Orders and refunds come from the shop&apos;s own records. Top-ups and payouts made outside CREOMS show after a
          Sync with Xendit{ledger.canSync ? "" : " (ask a Manager)"}.{" "}
          {ledger.xendit?.linesSyncedAt ? `Last synced ${formatWhen(ledger.xendit.linesSyncedAt)} by ${ledger.xendit.syncedByName}.` : "Not synced yet."}
        </p>
      )}
      {!ledger.codRead && (tab === "all" || tab === "payment") && (
        <p role="alert" className="border-b border-[#efebf4] bg-[#fffbeb] px-5 py-2.5 text-[13px] text-[#8a5a00]">
          Cash on Delivery collections could not be read. Reload to try again.
        </p>
      )}
      {!refundsRead && (tab === "all" || tab === "refund") && (
        <p role="alert" className="border-b border-[#efebf4] bg-[#fffbeb] px-5 py-2.5 text-[13px] text-[#8a5a00]">
          Refunds could not be loaded. Reload to try again.
        </p>
      )}
      {ledger.xendit?.truncated && (
        <p role="note" className="border-b border-[#efebf4] px-5 py-2.5 text-[13px] text-[#6e6680]">
          The last sync saved only the newest 500 Xendit lines; choose a shorter period and sync again for the rest.
        </p>
      )}
    </>
  );

  return (
    <>
      <TableToolbar state={table} label="Search and filter transactions" searchLabel="Search transactions" placeholder="Reference, Order no., channel or customer" split />
      {tabs}
      <div className="flex min-h-0 flex-1 gap-4">
        <TableCard notice={notices}>
          {entries.length === 0 ? (
            <EmptyState bare title={EMPTY[tab]} description={HINT[tab]} />
          ) : shown.length === 0 ? (
            <NoMatches noun="transactions" onClear={table.clear} />
          ) : (
            <Table aria-label="Transactions">
              <TableHeader>
                <TableRow>
                  {defs.map((col) => <SortableHead key={col.key} state={table} columnKey={col.key} align={col.align} />)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((entry) => (
                  <TableRow key={entry.id} clickable data-ledger-row data-source={entry.source}>
                    {defs.map((col) => (
                      <TableCell key={col.key} align={col.align} className={col.key === "amount" ? "pr-6" : undefined}>
                        <Cell column={col} entry={entry} tab={tab} canOpenReturns={canOpenReturns} canManage={canManage} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TableCard>
        {aside}
      </div>
    </>
  );
}
