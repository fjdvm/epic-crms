import { createBrandedPdf, manilaDate, manilaTimestamp, pesos, type Kpi, type Row, type Tone } from "@/lib/export/pdf-template";

import { COD_ENABLED } from "./payment-methods";
import {
  currentBalance, formatWhen, LEDGER_STATUS_LABELS, LEDGER_TYPE_LABELS, summarizeLedger, transactionRange, TRANSACTION_PERIOD_LABELS,
  type LedgerStatus, type LedgerType, type LedgerView,
} from "./transactions-ledger";

const STATUS_TONE: Record<LedgerStatus, Tone> = { successful: null, pending: "warn", failed: "down" };
const TYPE_ORDER: LedgerType[] = ["payment", "cod", "refund", "payout", "top-up", "other"];
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * The Transactions page as a printable PDF, from the same ledger the person sees for the chosen period: the money
 * figures, a summary by type, and every line. Read-only; nothing here changes money.
 */
export async function transactionsPdf(
  ledger: LedgerView,
  { now, preparedBy, toCollect, refundsRead, codEnabled = COD_ENABLED, range: chosen }: {
    now: Date; preparedBy: string; toCollect: number; refundsRead: boolean; codEnabled?: boolean;
    /** The exact dates picked in Settings › Reports, in place of the page's period. */
    range?: { from: Date; to: Date };
  },
): Promise<Buffer> {
  const period = chosen ? "Chosen dates" : TRANSACTION_PERIOD_LABELS[ledger.period];
  const range = chosen ?? transactionRange(ledger.period, now);
  const dates = range.from && range.to
    ? `${manilaDate.format(range.from)} – ${manilaDate.format(new Date(range.to.getTime() - 1))}`
    : "All time";
  const pdf = await createBrandedPdf({ title: "Transactions report", subtitle: [period, dates], now });

  pdf.meta([
    { label: "Period", value: period },
    { label: "Dates", value: dates },
    { label: "Prepared by", value: preparedBy },
    { label: "Generated", value: manilaTimestamp.format(now) },
  ]);

  const money = summarizeLedger(ledger.entries);
  const balance = currentBalance(ledger);
  const movement = ledger.shopMovement ?? null;
  const withCod = codEnabled && ledger.codRead;
  const total = withCod ? money.total : money.online;
  const kpis: Kpi[] = [
    {
      label: "Balance from Payment Gateway", value: balance === null ? "—" : pesos(balance),
      note: ledger.xendit
        ? `Synced ${formatWhen(ledger.xendit.syncedAt)} by ${ledger.xendit.syncedByName}${movement ? ", plus the shop's log since" : ""}${ledger.xendit.testMode ? " · test mode" : ""}`
        : movement === null ? "Not synced with Xendit yet" : "From the shop's log, before Xendit fees",
    },
    { label: "Online payments", value: pesos(money.online.centavos), note: `${plural(money.online.count, "payment")} through Xendit` },
    ...(codEnabled ? [{
      label: "COD payments", value: ledger.codRead ? pesos(money.cod.centavos) : "—",
      note: `${ledger.codRead ? `${plural(money.cod.count, "order")} collected · ` : ""}${pesos(toCollect)} to collect`,
    }] : []),
    {
      label: "Total payments", value: pesos(total.centavos),
      note: !codEnabled
        ? `${plural(total.count, "payment")} through Xendit`
        : withCod ? `${plural(total.count, "payment")} · COD and online` : `${plural(total.count, "payment")} online only · COD could not be read`,
    },
  ];
  pdf.kpis(kpis);

  const gaps = [
    ledger.xenditStale && (ledger.xendit?.linesSyncedAt
      ? `Xendit's lines are as of the last Sync with Xendit (${formatWhen(ledger.xendit.linesSyncedAt)}): top-ups and payouts since may be missing.`
      : "Not synced with Xendit yet: top-ups and payouts made outside CREOMS may be missing."),
    ledger.xendit?.truncated && "Xendit returned more lines than one sync holds: the oldest lines in the period may be missing.",
    codEnabled && !ledger.codRead && "Cash on Delivery collections could not be read and are missing.",
    !refundsRead && "Refunds could not be read: only refunds Xendit lists are shown.",
  ].filter((gap): gap is string => Boolean(gap));
  for (const gap of gaps) pdf.line(gap, true);

  pdf.section("Summary by type", "Successful lines are counted in the amount; pending and failed lines are counted apart.");
  const types = TYPE_ORDER.filter((type) => ledger.entries.some((e) => e.type === type));
  const lines = (type: LedgerType, status: LedgerStatus) => ledger.entries.filter((e) => e.type === type && e.status === status);
  pdf.table(["Type", "Successful", "Amount", "Pending", "Failed"],
    types.length
      ? types.map((type) => {
        const done = lines(type, "successful");
        return [LEDGER_TYPE_LABELS[type], String(done.length), pesos(done.reduce((sum, e) => sum + e.amount, 0)),
          String(lines(type, "pending").length), String(lines(type, "failed").length)];
      })
      : [{ cells: ["No transactions in this period.", "", "", "", ""], tones: ["muted"] }],
    { widths: [0.32, 0.16, 0.22, 0.15, 0.15], right: [1, 2, 3, 4] });

  pdf.section("Transactions", `${plural(ledger.entries.length, "line")}, newest first. Times are Philippine time.`);
  const rows: Row[] = ledger.entries.map((e) => ({
    cells: [formatWhen(e.createdAt), LEDGER_STATUS_LABELS[e.status], pesos(e.amount), LEDGER_TYPE_LABELS[e.type], e.channel, e.reference],
    tones: [null, STATUS_TONE[e.status], null, null, null, null],
  }));
  pdf.table(["Created", "Status", "Amount", "Type", "Method", "Reference"],
    rows.length ? rows : [{ cells: ["No transactions in this period.", "", "", "", "", ""], tones: ["muted"] }],
    { widths: [0.2, 0.12, 0.14, 0.15, 0.14, 0.25], right: [2] });

  return pdf.finish();
}
