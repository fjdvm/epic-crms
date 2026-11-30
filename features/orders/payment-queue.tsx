"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { StatusTabs } from "@/components/shared/status-tabs";
import { ABOVE_ROW_LINK, CLICKABLE_ROW, RowLink } from "@/components/shared/row-link";
import { formatPesos, formatWholePesos } from "@/features/customer-profiles/format";

import { CELL, COLUMNS, GRID, HEAD, STEPS, TABS } from "./payments-layout";
import {
  NoMatches,
  StateSortHeader,
  stateAriaSort,
  TableToolbar,
  useTableState,
} from "@/components/shared/table-controls/use-table-state";
import type { ColumnDef } from "@/lib/table/sort-filter";
import { summarize, type PaymentRow, type PaymentTab } from "./payments";
import type { RefundRow } from "./refunds";
import { RefundsTable } from "./refunds-table";
import { summarizeLedger, TRANSACTION_PERIOD_LABELS, DEFAULT_TRANSACTION_PERIOD, type LedgerView } from "./transactions-ledger";
import { TransactionsTable } from "./transactions-table";

type ViewTab = PaymentTab | "refunds" | "all";

const NO_LEDGER: LedgerView = { entries: [], period: DEFAULT_TRANSACTION_PERIOD, xendit: null, codRead: true };
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

const METHOD: Record<PaymentRow["method"], string> = { gcash: "GCash", maya: "Maya", "bank-transfer": "Bank transfer", "cash-on-delivery": "Cash on delivery" };

/** What each column sorts, searches and filters by. */
const PAYMENT_COLUMNS: ColumnDef<PaymentRow>[] = [
  { key: "order", label: "Order", sortValue: (r) => r.id, searchText: (r) => `#${r.id}` },
  { key: "customer", label: "Customer", sortValue: (r) => r.customer.name, searchText: (r) => r.customer.name },
  {
    key: "method",
    label: "Method",
    sortValue: (r) => METHOD[r.method],
    filter: { label: "Method", value: (r) => METHOD[r.method] },
  },
  { key: "paidBy", label: "Paid", sortValue: (r) => paidLabel(r) },
  { key: "amount", label: "Amount", sortValue: (r) => r.total },
  { key: "when", label: "When", sortValue: (r) => r.paid?.at ?? null },
];

/** How the money came in: Xendit for online Orders, Staff for Orders from before online payment, cash for COD. */
function paidLabel(r: PaymentRow): string {
  if (r.method === "cash-on-delivery") return "Cash on delivery";
  return r.paid?.online ? "Xendit" : r.paid ? "Staff (before online payment)" : "—";
}

/** "10 min ago", "3 hrs ago", "2 days ago". */
function ago(date: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function Stat({ label, value, note, noteClassName }: { label: string; value: string; note: string; noteClassName: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-xl border border-[#e6e1ee] bg-white px-5 py-4 leading-[normal]">
      <p className="text-[13px] font-medium text-[#71717a]">{label}</p>
      <p className="text-2xl font-semibold text-[#18181b]">{value}</p>
      <p className={`text-xs ${noteClassName}`}>{note}</p>
    </div>
  );
}

function Row({ order, tab, now }: { order: PaymentRow; tab: PaymentTab; now: Date }) {
  const cells = [
    <RowLink key="o" href={`/orders/${order.id}`} className="font-medium text-[#5b2a86]">#{order.id}</RowLink>,
    <span key="c" className="max-w-full truncate pr-3">{order.customer.name}</span>,
    METHOD[order.method],
    <span key="p" className="truncate pr-3">{paidLabel(order)}</span>,
    <span key="a" className="flex items-center gap-1.5">
      {formatPesos(order.total)}
      {tab === "paid" && <Check aria-label="Paid" className="size-3.5 text-[#16a34a]" />}
    </span>,
    <span key="w" className="text-[13px] text-[#71717a]">{order.paid ? ago(order.paid.at, now) : "—"}</span>,
    <Link key="v" href={`/orders/${order.id}`} className="text-[13px] font-medium text-[#5b2a86]">View</Link>,
  ];

  return (
    <div data-payment-row className="mb-2 rounded-xl border border-[#e6e1ee] bg-white px-2">
      <div className={`${GRID} ${CLICKABLE_ROW} items-center rounded-lg py-2.5`}>
        {cells.map((cell, i) => (
          <div key={i} className={`${CELL} ${COLUMNS[i].className}`}>
            {/* The last column holds this row's own link, so it keeps its click above the row's link. */}
            {i === cells.length - 1 ? <span className={ABOVE_ROW_LINK}>{cell}</span> : cell}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The Payments page: the Xendit and COD ledger, the Cash on Delivery still to collect, what has come in, and refunds.
 * Read-only: online Orders are paid through Xendit and manual payment proofs are retired (#826), so nothing here marks an Order paid.
 */
export function PaymentsView({ rows, now, refunds = [], canOpenReturns = false, canManage = false, ledger = NO_LEDGER, initialTab = "all" }: {
  rows: PaymentRow[]; now: Date;
  /** Refunds settled on Returns in the last 30 days; null when they could not be read. */
  refunds?: RefundRow[] | null;
  /** A Manager may retry, check or record a refund by hand. */
  canManage?: boolean;
  canOpenReturns?: boolean;
  /** Xendit's transactions and the COD collected in the chosen period, with the live Xendit balance. */
  ledger?: LedgerView;
  /** The page opens on All transactions. */
  initialTab?: ViewTab;
}) {
  const [tab, setTab] = useState<ViewTab>(initialTab);
  const summary = summarize(rows, now);
  const money = summarizeLedger(ledger.entries);
  const period = TRANSACTION_PERIOD_LABELS[ledger.period];
  const xenditDown = "Xendit could not be reached";
  const inTab = tab === "refunds" || tab === "all" ? [] : summary.tabs[tab];
  const table = useTableState(inTab, PAYMENT_COLUMNS);
  const shown = table.rows;
  const empty = TABS.find((t) => t.key === tab)?.empty ?? "";

  const aside = (
    <div className="hidden w-[340px] shrink-0 flex-col gap-4 overflow-auto xl:flex">
      <section className="flex flex-col gap-3.5 rounded-xl border border-[#e6e1ee] bg-white p-5 leading-[normal]">
        <h2 className="text-[15px] font-semibold text-[#18181b]">How a payment is confirmed</h2>
        {STEPS.map(({ title, note }, i) => (
          <div key={title} className="flex items-start gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#efe6f8] text-xs font-semibold text-[#5b2a86]">
              {i + 1}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="text-sm font-medium text-[#18181b]">{title}</p>
              <p className="text-xs text-[#71717a]">{note}</p>
            </div>
          </div>
        ))}
      </section>
      <section className="flex flex-col gap-3.5 rounded-xl border border-[#e6e1ee] bg-white p-5 leading-[normal]">
        <h2 className="text-[15px] font-semibold text-[#18181b]">Cash on delivery</h2>
        <p className="text-[13px] text-[#71717a]">
          The Order ships as COD to collect and counts as collected once it is delivered.
        </p>
      </section>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <div className="flex shrink-0 gap-4">
        <Stat
          label={`Top up · ${period}`}
          value={ledger.xendit ? formatWholePesos(money.topUp.centavos) : "—"}
          note={ledger.xendit ? plural(money.topUp.count, "top-up") : xenditDown}
          noteClassName="text-[#71717a]"
        />
        <Stat
          label={`COD payments · ${period}`}
          value={ledger.codRead ? formatWholePesos(money.cod.centavos) : "—"}
          note={`${ledger.codRead ? `${plural(money.cod.count, "order")} collected · ` : ""}${formatWholePesos(summary.toCollect.centavos)} to collect`}
          noteClassName="text-[#1d4f91]"
        />
        <Stat
          label={`Online payments · ${period}`}
          value={ledger.xendit ? formatWholePesos(money.online.centavos) : "—"}
          note={ledger.xendit ? `${plural(money.online.count, "payment")} through Xendit` : xenditDown}
          noteClassName="text-[#15803d]"
        />
        <Stat
          label="Balance"
          value={ledger.xendit ? formatPesos(ledger.xendit.balanceInCentavos) : "—"}
          note={ledger.xendit ? `Xendit cash balance, now${ledger.xendit.testMode ? " · test mode" : ""}` : xenditDown}
          noteClassName="text-[#5b2a86]"
        />
      </div>

      <StatusTabs
        label="Payment tabs"
        active={tab}
        onSelect={setTab}
        tabs={[
          { key: "all" as ViewTab, label: "All transactions", count: ledger.entries.length },
          ...TABS.map(({ key, label }) => ({ key: key as ViewTab, label, count: summary.tabs[key].length })),
          { key: "refunds", label: "Refunds", count: refunds?.length ?? "–" },
        ]}
      />

      {tab === "all" ? (
        <TransactionsTable ledger={ledger} aside={aside} />
      ) : (
        <>
          {tab !== "refunds" && (
            <TableToolbar state={table} label="Search and filter payments" searchLabel="Search payments" placeholder="Order no. or customer" />
          )}

          <div className="flex min-h-0 flex-1 gap-4">
            {/* No padding on the scroller, so the sticky header sits flush at its top edge; the content carries the padding. */}
            <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-xl border border-[#e6e1ee] bg-white">
              {tab === "refunds" ? (
                <div className="p-5"><RefundsTable refunds={refunds} canOpenReturns={canOpenReturns} canManage={canManage} /></div>
              ) : inTab.length === 0 ? (
                <EmptyState bare title={empty} description="Nothing to do in this tab right now." />
              ) : shown.length === 0 ? (
                <NoMatches noun="payments" onClear={table.clear} />
              ) : (
                <div className="min-w-[860px] pb-5">
                  {/* Lined up with the row cards: the page padding, the card border and the card's own inset. */}
                  <div className={`${GRID} sticky top-0 z-30 mb-2 items-center border-b border-[#efebf4] bg-white px-[29px] pt-6 pb-2 text-xs font-medium leading-[normal] text-[#6e6680]`}>
                    {COLUMNS.map((col) => (
                      <div key={col.key} role="columnheader" aria-sort={stateAriaSort(table, col.key)} className={`${HEAD} ${col.className}`}>
                        {col.header && <StateSortHeader state={table} columnKey={col.key} align={col.align} />}
                      </div>
                    ))}
                  </div>
                  <div className="px-5">
                    {shown.map((order) => (
                      <Row key={order.id} order={order} tab={tab as PaymentTab} now={now} />
                    ))}
                  </div>
                </div>
              )}
            </div>
            {aside}
          </div>
        </>
      )}
    </div>
  );
}
