"use client";

import { useState } from "react";

import { StatusTabs } from "@/components/shared/status-tabs";
import { formatPesos, formatWholePesos } from "@/features/customer-profiles/format";

import { COD_ENABLED } from "./payment-methods";
import { STEPS } from "./payments-layout";
import {
  currentBalance, DEFAULT_TRANSACTION_PERIOD, formatWhen, LEDGER_TABS, ledgerTab, summarizeLedger, TRANSACTION_PERIOD_LABELS, type LedgerView,
} from "./transactions-ledger";
import { TransactionsTable, type TransactionsTab } from "./transactions-table";

const NO_LEDGER: LedgerView = { entries: [], period: DEFAULT_TRANSACTION_PERIOD, xendit: null, xenditStale: true, canSync: false, codRead: true };
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function Stat({ label, value, note, noteClassName }: { label: string; value: string; note: string; noteClassName: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-xl border border-[#e6e1ee] bg-white px-5 py-4 leading-[normal]">
      <p className="text-[13px] font-medium text-[#71717a]">{label}</p>
      <p className="text-2xl font-semibold text-[#18181b]">{value}</p>
      <p className={`text-xs ${noteClassName}`}>{note}</p>
    </div>
  );
}

/**
 * The Transactions page, from the shop's own log: online payments and refunds the storefront recorded, the saved copy of
 * Xendit's lines (payouts, top-ups) from the last Sync with Xendit, and the Cash on Delivery collected
 * or still to collect, and every refund, in tabs All · Payment · Payout · Refund · Others. Read-only: online Orders
 * are paid through Xendit and manual payment proofs are retired (#826); a Manager's refund actions are the only buttons.
 */
export function TransactionsView({ ledger = NO_LEDGER, toCollect = 0, refundsRead = true, canOpenReturns = false, canManage = false, initialTab = "all", codEnabled = COD_ENABLED }: {
  /** Xendit's transactions, COD collected and still to collect, and every refund, for the chosen period. */
  ledger?: LedgerView;
  /** Centavos of Cash on Delivery still out with couriers. */
  toCollect?: number;
  /** False when the refunds could not be read. */
  refundsRead?: boolean;
  canOpenReturns?: boolean;
  /** A Manager may retry, check or record a refund by hand. */
  canManage?: boolean;
  initialTab?: TransactionsTab;
  /** Cash on Delivery is shown; on since the owner's decision of 2026-12-08. */
  codEnabled?: boolean;
}) {
  const [tab, setTab] = useState<TransactionsTab>(initialTab);
  const money = summarizeLedger(ledger.entries);
  const period = TRANSACTION_PERIOD_LABELS[ledger.period];
  const notSynced = "Not synced with Xendit yet";
  const balance = currentBalance(ledger);
  const movement = ledger.shopMovement ?? null;
  const balanceNote = ledger.xendit
    ? `As of ${formatWhen(ledger.xendit.syncedAt)}, synced by ${ledger.xendit.syncedByName}${movement ? ", plus the shop's log since" : ""}${ledger.xendit.testMode ? " · test mode" : ""}`
    : movement === null ? notSynced : "From the shop's log, before Xendit fees · not synced with Xendit yet";
  const withCod = codEnabled && ledger.codRead;
  const total = withCod ? money.total : money.online;
  const totalNote = !codEnabled
    ? `${plural(total.count, "payment")} through Xendit`
    : withCod ? `${plural(total.count, "payment")} · COD and online` : `${plural(total.count, "payment")} online only · COD could not be read`;
  const inTab = (key: TransactionsTab) => (key === "all" ? ledger.entries : ledger.entries.filter((e) => ledgerTab(e) === key));

  const aside = (
    <div className="hidden w-[340px] shrink-0 flex-col gap-4 overflow-auto 2xl:flex">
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
      {codEnabled ? (
        <section className="flex flex-col gap-3.5 rounded-xl border border-[#e6e1ee] bg-white p-5 leading-[normal]">
          <h2 className="text-[15px] font-semibold text-[#18181b]">Cash on delivery</h2>
          <p className="text-[13px] text-[#71717a]">
            The Order ships as COD to collect and shows as Pending under Payment until it is delivered, then counts as collected.
          </p>
        </section>
      ) : null}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <div className="flex shrink-0 gap-4">
        <Stat
          label="Balance from Payment Gateway"
          value={balance === null ? "—" : formatPesos(balance)}
          note={balanceNote}
          noteClassName="text-[#5b2a86]"
        />
        <Stat
          label={`Online payments · ${period}`}
          value={formatWholePesos(money.online.centavos)}
          note={`${plural(money.online.count, "payment")} through Xendit`}
          noteClassName="text-[#15803d]"
        />
        {codEnabled ? (
          <Stat
            label={`COD payments · ${period}`}
            value={ledger.codRead ? formatWholePesos(money.cod.centavos) : "—"}
            note={`${ledger.codRead ? `${plural(money.cod.count, "order")} collected · ` : ""}${formatWholePesos(toCollect)} to collect`}
            noteClassName="text-[#1d4f91]"
          />
        ) : null}
        <Stat
          label={`Total payments · ${period}`}
          value={formatWholePesos(total.centavos)}
          note={totalNote}
          noteClassName="text-[#18181b]"
        />
      </div>

      <TransactionsTable tab={tab} entries={inTab(tab)} ledger={ledger} refundsRead={refundsRead}
        canOpenReturns={canOpenReturns} canManage={canManage} aside={aside}
        tabs={
          <StatusTabs
            label="Transaction tabs"
            active={tab}
            onSelect={setTab}
            tabs={[
              { key: "all" as TransactionsTab, label: "All", count: ledger.entries.length },
              ...LEDGER_TABS.map(({ key, label }) => ({ key: key as TransactionsTab, label, count: inTab(key).length })),
            ]}
          />
        } />
    </div>
  );
}
