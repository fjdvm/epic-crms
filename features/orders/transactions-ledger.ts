import { resolvePeriod } from "@/features/dashboard/period";
import type { XenditLedger, XenditTransaction } from "@/lib/storefront";

/**
 * The Transactions page's ledger: the shop's Xendit transactions (online payments, top-ups, refunds, payouts)
 * and the Cash on Delivery collected on delivery, newest first. Read-only; nothing here changes money.
 */

export const TRANSACTION_PERIODS = ["today", "7-days", "30-days", "all"] as const;
export type TransactionPeriod = (typeof TRANSACTION_PERIODS)[number];
export const TRANSACTION_PERIOD_LABELS: Record<TransactionPeriod, string> = {
  today: "Today", "7-days": "7 days", "30-days": "30 days", all: "All time",
};
/** The work tabs keep 30 days, so the ledger opens on the same span. */
export const DEFAULT_TRANSACTION_PERIOD: TransactionPeriod = "30-days";

export function parseTransactionPeriod(raw: unknown): TransactionPeriod {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (TRANSACTION_PERIODS as readonly unknown[]).includes(value) ? (value as TransactionPeriod) : DEFAULT_TRANSACTION_PERIOD;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole Philippine days, half-open [from, to); All time has no bounds. */
export function transactionRange(period: TransactionPeriod, now: Date): { from?: Date; to?: Date } {
  if (period === "all") return {};
  if (period === "30-days") {
    // Manila keeps no daylight saving, so whole days are exact.
    const today = resolvePeriod("today", now);
    return { from: new Date(today.start.getTime() - 29 * DAY_MS), to: today.end };
  }
  const { start, end } = resolvePeriod(period, now);
  return { from: start, to: end };
}

export type LedgerType = "payment" | "cod" | "top-up" | "refund" | "payout" | "other";
export type LedgerStatus = "successful" | "pending" | "failed";

export const LEDGER_TYPE_LABELS: Record<LedgerType, string> = {
  payment: "Online payment", cod: "Cash on delivery", "top-up": "Top up", refund: "Refund", payout: "Payout", other: "Other",
};
export const LEDGER_STATUS_LABELS: Record<LedgerStatus, string> = { successful: "Successful", pending: "Pending", failed: "Failed" };
export const LEDGER_STATUS_STYLE: Record<LedgerStatus, string> = {
  successful: "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]",
  pending: "border-[#fde68a] bg-[#fffbeb] text-[#8a5a00]",
  failed: "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]",
};

const when = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

/** "30 Nov 2026, 04:17 PM", Philippine time. */
export const formatWhen = (date: Date) => when.format(date);

export interface LedgerEntry {
  id: string;
  createdAt: Date;
  status: LedgerStatus;
  type: LedgerType;
  /** Centavos. */
  amount: number;
  /** "GCash", "Maya", "Cash on delivery", or Xendit's channel code. */
  channel: string;
  reference: string;
  /** The Order the line belongs to, when its reference names one. */
  orderId: number | null;
}

/** One Cash on Delivery Order the courier or the shop collected. */
export interface CodCollection { orderId: number; collectedAt: Date; amount: number }

const XENDIT_TYPES: Record<string, LedgerType> = {
  PAYMENT: "payment", TOPUP: "top-up", TOP_UP: "top-up", REFUND: "refund",
  DISBURSEMENT: "payout", BATCH_DISBURSEMENT: "payout", PAYOUT: "payout", REMITTANCE_PAYOUT: "payout",
};
const SUCCESSFUL = ["SUCCESSFUL", "SUCCESS", "SUCCEEDED", "COMPLETED", "SETTLED", "PAID"];
const PENDING = ["PENDING", "ACCEPTED", "REQUESTED"];
const CHANNELS: Record<string, string> = { PH_GCASH: "GCash", GCASH: "GCash", PH_PAYMAYA: "Maya", PAYMAYA: "Maya", PH_GRABPAY: "GrabPay", PH_SHOPEEPAY: "ShopeePay" };

/** `order-5074` and its retries (`order-5074-2`) name Order #5074. */
export function orderIdFromReference(reference: string | null): number | null {
  const match = reference ? /^order-(\d+)(?:-\d+)?$/.exec(reference) : null;
  return match ? Number(match[1]) : null;
}

export function fromXendit(t: XenditTransaction): LedgerEntry {
  const status = t.status.toUpperCase();
  return {
    id: t.id,
    createdAt: t.createdAt,
    status: SUCCESSFUL.includes(status) ? "successful" : PENDING.includes(status) ? "pending" : "failed",
    type: XENDIT_TYPES[t.type.toUpperCase()] ?? "other",
    amount: t.amountInCentavos,
    channel: (t.channelCode && (CHANNELS[t.channelCode.toUpperCase()] ?? t.channelCode)) ?? (t.channelCategory ?? "—"),
    reference: t.referenceId ?? t.id,
    orderId: orderIdFromReference(t.referenceId),
  };
}

export function fromCod(c: CodCollection): LedgerEntry {
  return {
    id: `cod-${c.orderId}`, createdAt: c.collectedAt, status: "successful", type: "cod",
    amount: c.amount, channel: "Cash on delivery", reference: `order-${c.orderId}`, orderId: c.orderId,
  };
}

/** Xendit and COD lines together, newest first. Either source may be missing (null) when it could not be read. */
export function buildLedger(xendit: XenditLedger | null, cod: CodCollection[] | null): LedgerEntry[] {
  return [...(xendit?.transactions.map(fromXendit) ?? []), ...(cod?.map(fromCod) ?? [])]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
}

export interface LedgerTotal { count: number; centavos: number }

/** The money cards: successful lines only. */
export function summarizeLedger(entries: readonly LedgerEntry[]): { topUp: LedgerTotal; cod: LedgerTotal; online: LedgerTotal } {
  const total = (type: LedgerType): LedgerTotal => {
    const lines = entries.filter((e) => e.type === type && e.status === "successful");
    return { count: lines.length, centavos: lines.reduce((sum, e) => sum + e.amount, 0) };
  };
  return { topUp: total("top-up"), cod: total("cod"), online: total("payment") };
}

/** What the page hands the view. */
export interface LedgerView {
  entries: LedgerEntry[];
  period: TransactionPeriod;
  /** Null when Xendit could not be reached through the storefront. */
  xendit: { balanceInCentavos: number; testMode: boolean; truncated: boolean } | null;
  /** False when the COD collections could not be read. */
  codRead: boolean;
}
