import { resolvePeriod } from "@/features/dashboard/period";
import type { XenditTransaction } from "@/lib/storefront";

import type { RefundRow } from "./refunds";

/**
 * The Transactions page's ledger: the shop's Xendit transactions (online payments, top-ups, refunds, payouts),
 * the Cash on Delivery collected or still to collect, and every refund (joined to its Xendit line when Xendit has
 * one), newest first. Read-only; nothing here changes money.
 */

export const TRANSACTION_PERIODS = ["today", "7-days", "30-days", "all"] as const;
export type TransactionPeriod = (typeof TRANSACTION_PERIODS)[number];
export const TRANSACTION_PERIOD_LABELS: Record<TransactionPeriod, string> = {
  today: "Today", "7-days": "7 days", "30-days": "30 days", all: "All time",
};
/** The work tabs keep 30 days, so the ledger opens on the same span. */
export const DEFAULT_TRANSACTION_PERIOD: TransactionPeriod = "30-days";

/** The tab a link opens on (`?tab=refund`, from Unusual activity's stale-refund card); anything else opens All. */
export function parseTransactionTab(raw: unknown): "all" | LedgerTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return ["payment", "payout", "refund", "other"].includes(value as string) ? (value as LedgerTab) : "all";
}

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

/** The page's tabs, besides All. */
export type LedgerTab = "payment" | "payout" | "refund" | "other";
export const LEDGER_TABS: { key: LedgerTab; label: string; empty: string }[] = [
  { key: "payment", label: "Payment", empty: "No payments in this period." },
  { key: "payout", label: "Payout", empty: "No payouts in this period." },
  { key: "refund", label: "Refund", empty: "No refunds in this period." },
  { key: "other", label: "Others", empty: "No top-ups or other Xendit lines in this period." },
];
const TAB_OF: Record<LedgerType, LedgerTab> = { payment: "payment", cod: "payment", payout: "payout", refund: "refund", "top-up": "other", other: "other" };
export const ledgerTab = (entry: Pick<LedgerEntry, "type">): LedgerTab => TAB_OF[entry.type];

/** How the money moved, for the method filter and the logo. */
export type LedgerMethod = "qrph" | "gcash" | "maya" | "grabpay" | "shopeepay" | "bank" | "card" | "cod" | "xendit" | "other";
export const LEDGER_METHOD_LABELS: Record<LedgerMethod, string> = {
  qrph: "QR Ph", gcash: "GCash", maya: "Maya", grabpay: "GrabPay", shopeepay: "ShopeePay", bank: "Bank", card: "Card",
  cod: "Cash on delivery", xendit: "Xendit", other: "Other",
};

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
  /** "GCash", "Maya", "BPI", "Cash on delivery", or Xendit's channel code. */
  channel: string;
  method: LedgerMethod;
  /** The logo under `public/assets/payment-methods/` (`gcash`, `bpi`, …); null shows the method's icon. */
  logo: string | null;
  reference: string;
  /** The Order the line belongs to, when its reference names one. */
  orderId: number | null;
  /**
   * Where the line comes from: a Xendit transaction, COD collected, COD still to collect, or a refund Xendit has no
   * line for yet (waiting for the Customer's account, or sent by hand), or an online payment the storefront recorded
   * that Xendit's transaction list did not return (it failed, or has not listed it yet).
   */
  source: "xendit" | "cod" | "cod-to-collect" | "refund" | "invoice";
  /** The refund this line settles, with its Return or Order and who approved it. */
  refund?: RefundRow;
}

/** One Cash on Delivery Order the courier or the shop collected. */
export interface CodCollection { orderId: number; collectedAt: Date; amount: number }

const XENDIT_TYPES: Record<string, LedgerType> = {
  PAYMENT: "payment", TOPUP: "top-up", TOP_UP: "top-up", REFUND: "refund",
  DISBURSEMENT: "payout", BATCH_DISBURSEMENT: "payout", PAYOUT: "payout", REMITTANCE_PAYOUT: "payout",
};
const SUCCESSFUL = ["SUCCESSFUL", "SUCCESS", "SUCCEEDED", "COMPLETED", "SETTLED", "PAID"];
const PENDING = ["PENDING", "ACCEPTED", "REQUESTED"];
/** Xendit channel codes (with or without `PH_` / `DD_`): label, method and logo. */
const CHANNELS: Record<string, { label: string; method: LedgerMethod; logo: string | null }> = {
  QRPH: { label: "QR Ph", method: "qrph", logo: null },
  GCASH: { label: "GCash", method: "gcash", logo: "gcash" },
  PAYMAYA: { label: "Maya", method: "maya", logo: "maya" },
  MAYA: { label: "Maya", method: "maya", logo: "maya" },
  GRABPAY: { label: "GrabPay", method: "grabpay", logo: "grabpay" },
  SHOPEEPAY: { label: "ShopeePay", method: "shopeepay", logo: "shopeepay" },
  BPI: { label: "BPI", method: "bank", logo: "bpi" },
  BDO: { label: "BDO", method: "bank", logo: "bdo" },
  UBP: { label: "UnionBank", method: "bank", logo: "unionbank" },
  UNIONBANK: { label: "UnionBank", method: "bank", logo: "unionbank" },
  RCBC: { label: "RCBC", method: "bank", logo: "rcbc" },
  LBP: { label: "Landbank", method: "bank", logo: "landbank" },
  LANDBANK: { label: "Landbank", method: "bank", logo: "landbank" },
  MET: { label: "Metrobank", method: "bank", logo: "metrobank" },
  METROBANK: { label: "Metrobank", method: "bank", logo: "metrobank" },
  CHINABANK: { label: "Chinabank", method: "bank", logo: null },
  PNB: { label: "PNB", method: "bank", logo: null },
  SECB: { label: "Security Bank", method: "bank", logo: null },
};
const BANK_CATEGORIES = ["BANK", "BANK_TRANSFER", "DIRECT_DEBIT", "VIRTUAL_ACCOUNT", "DIRECT_BANK_TRANSFER"];
const CARD_CATEGORIES = ["CARD", "CARDS", "CREDIT_CARD"];

/** Label, method and logo for a Xendit line, from its channel code or, failing that, its category. */
export function channelOf(code: string | null, category: string | null, type: LedgerType): { label: string; method: LedgerMethod; logo: string | null } {
  const key = code?.toUpperCase().replace(/^(PH_|DD_)/, "") ?? "";
  const known = CHANNELS[key];
  if (known) return known;
  const group = category?.toUpperCase() ?? "";
  if (BANK_CATEGORIES.includes(group)) return { label: code ?? "Bank", method: "bank", logo: null };
  if (CARD_CATEGORIES.includes(group)) return { label: code ?? "Card", method: "card", logo: null };
  if (!code && !category && (type === "top-up" || type === "other")) return { label: "Xendit", method: "xendit", logo: "xendit" };
  return { label: code ?? category ?? "—", method: "other", logo: null };
}

/** `order-5074` and its retries (`order-5074-2`) name Order #5074. */
export function orderIdFromReference(reference: string | null): number | null {
  const match = reference ? /^order-(\d+)(?:-\d+)?$/.exec(reference) : null;
  return match ? Number(match[1]) : null;
}

export function fromXendit(t: XenditTransaction): LedgerEntry {
  const status = t.status.toUpperCase();
  const type = XENDIT_TYPES[t.type.toUpperCase()] ?? "other";
  const channel = channelOf(t.channelCode, t.channelCategory, type);
  return {
    id: t.id,
    createdAt: t.createdAt,
    status: SUCCESSFUL.includes(status) ? "successful" : PENDING.includes(status) ? "pending" : "failed",
    type,
    amount: t.amountInCentavos,
    channel: channel.label,
    method: channel.method,
    logo: channel.logo,
    reference: t.referenceId ?? t.id,
    orderId: orderIdFromReference(t.referenceId),
    source: "xendit",
  };
}

const COD = { channel: "Cash on delivery", method: "cod" as const, logo: null };

export function fromCod(c: CodCollection): LedgerEntry {
  return {
    id: `cod-${c.orderId}`, createdAt: c.collectedAt, status: "successful", type: "cod",
    amount: c.amount, ...COD, reference: `order-${c.orderId}`, orderId: c.orderId, source: "cod",
  };
}

/** One Cash on Delivery Order still out with the courier: a pending payment until it is delivered. */
export interface CodToCollect { orderId: number; createdAt: Date; amount: number }

export function fromCodToCollect(c: CodToCollect): LedgerEntry {
  return {
    id: `cod-to-collect-${c.orderId}`, createdAt: c.createdAt, status: "pending", type: "cod",
    amount: c.amount, ...COD, reference: `order-${c.orderId}`, orderId: c.orderId, source: "cod-to-collect",
  };
}

/** One online payment the storefront recorded from Xendit's webhook. Centavos. */
export interface PaidInvoice { invoiceId: string; orderId: number; paidAt: Date; amount: number; channel: string | null }

export function fromInvoice(p: PaidInvoice): LedgerEntry {
  const channel = channelOf(p.channel, null, "payment");
  return {
    id: `invoice-${p.invoiceId}`, createdAt: p.paidAt, status: "successful", type: "payment", amount: p.amount,
    channel: channel.label, method: channel.method, logo: channel.logo, reference: `order-${p.orderId}`, orderId: p.orderId, source: "invoice",
  };
}

const REFUND_METHOD: Record<string, { label: string; method: LedgerMethod; logo: string | null }> = {
  gcash: CHANNELS.GCASH, maya: CHANNELS.MAYA, "bank-transfer": { label: "Bank", method: "bank", logo: null },
};

/** A refund Xendit has no line for (yet): waiting for the Customer's account, on its way, failed, or sent by hand. */
export function fromRefund(r: RefundRow): LedgerEntry {
  const state = r.status ?? "manual-done";
  const channel = (r.method && REFUND_METHOD[r.method]) || { label: "—", method: "other" as const, logo: null };
  return {
    id: `refund-${r.refundId ?? `return-${r.returnId}`}`, createdAt: r.createdAt ?? r.refundedAt,
    status: state === "succeeded" || state === "manual-done" ? "successful" : state === "failed" ? "failed" : "pending",
    type: "refund", amount: r.amountInCentavos, channel: channel.label, method: channel.method, logo: channel.logo,
    reference: r.reference ?? r.number, orderId: r.orderId, source: "refund", refund: r,
  };
}

/**
 * Every line together, newest first. Any source may be missing (null) when it could not be read.
 * The storefront sends each refund to Xendit under its own refund id as the reference, so a Xendit line whose
 * reference is a refund's id is that refund: it gets the refund's details, and a payout that pays back a bank or Cash
 * on Delivery refund counts as a refund. A refund with no Xendit line still shows, on its own. So does an online
 * payment the storefront recorded when Xendit's list has no payment for that Order.
 */
export function buildLedger(
  xendit: readonly XenditTransaction[] | null,
  cod: CodCollection[] | null,
  refunds: RefundRow[] | null = null,
  toCollect: CodToCollect[] = [],
  invoices: PaidInvoice[] | null = null,
): LedgerEntry[] {
  const byId = new Map((refunds ?? []).filter((r) => r.refundId).map((r) => [r.refundId as string, r]));
  const matched = new Set<RefundRow>();
  const lines = (xendit ?? []).map((t) => {
    const entry = fromXendit(t);
    const refund = t.referenceId ? byId.get(t.referenceId) : undefined;
    if (!refund || (entry.type !== "refund" && entry.type !== "payout")) return entry;
    matched.add(refund);
    return { ...entry, type: "refund" as const, orderId: refund.orderId, refund };
  });
  const unmatched = (refunds ?? []).filter((r) => !matched.has(r)).map(fromRefund);
  const paidOnXendit = new Set(lines.filter((e) => e.type === "payment" && e.orderId !== null).map((e) => e.orderId));
  const recorded = (invoices ?? []).filter((p) => !paidOnXendit.has(p.orderId)).map(fromInvoice);
  return [...lines, ...(cod?.map(fromCod) ?? []), ...toCollect.map(fromCodToCollect), ...unmatched, ...recorded]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
}

export interface LedgerTotal { count: number; centavos: number }

/** The money cards: successful lines only. */
export function summarizeLedger(entries: readonly LedgerEntry[]): { cod: LedgerTotal; online: LedgerTotal; total: LedgerTotal } {
  const total = (type: LedgerType): LedgerTotal => {
    const lines = entries.filter((e) => e.type === type && e.status === "successful");
    return { count: lines.length, centavos: lines.reduce((sum, e) => sum + e.amount, 0) };
  };
  const cod = total("cod");
  const online = total("payment");
  return { cod, online, total: { count: cod.count + online.count, centavos: cod.centavos + online.centavos } };
}

/** The Balance card: Xendit's last synced balance plus the shop's own movements since; null when neither is known. */
export function currentBalance(view: Pick<LedgerView, "xendit" | "shopMovement">): number | null {
  const movement = view.shopMovement ?? null;
  if (!view.xendit && movement === null) return null;
  return (view.xendit?.balanceInCentavos ?? 0) + (movement ?? 0);
}

/** What the page hands the view. */
export interface LedgerView {
  entries: LedgerEntry[];
  period: TransactionPeriod;
  /**
   * The last "Sync with Xendit": the balance then and who ran it. The page never reads Xendit itself; its Xendit lines
   * are the shop's saved copy. Null before the first sync, or when the saved copy could not be read.
   */
  xendit: { balanceInCentavos: number; testMode: boolean; truncated: boolean; syncedAt: Date; syncedByName: string; linesSyncedAt: Date | null } | null;
  /**
   * Centavos the shop's own records show moving through Xendit since the last sync (or ever, before one): online
   * payments in, less refunds Xendit sent. Added to the synced balance for the Balance card. Null when unreadable.
   */
  shopMovement?: number | null;
  /** No sync for a day (or ever): top-ups and payouts made outside CREOMS may be missing. */
  xenditStale: boolean;
  /** A Manager may sync with Xendit. */
  canSync: boolean;
  /** False when the COD collections could not be read. */
  codRead: boolean;
}
