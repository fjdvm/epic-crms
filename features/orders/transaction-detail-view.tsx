import Link from "next/link";
import type { ReactNode } from "react";

import { ChevronRight } from "lucide-react";

import { CopyValue } from "@/components/shared/copy-value";
import { formatPesos } from "@/features/customer-profiles/format";
import { orderLabel } from "@/features/customer-profiles/rules";
import type { XenditPaymentDetail, XenditTransactionDetail } from "@/lib/storefront";
import { cn } from "@/lib/utils";

import type { TransactionOrder } from "./transaction-detail";
import { PaymentMethodLogo } from "./payment-method-logo";
import type { RefundRow } from "./refunds";
import { RefundRowActions } from "./refund-row-actions";
import { REFUND_STATE_LABEL, REFUND_STATE_TONE, refundState } from "./refund-state";
import { StatusPill } from "./status-pill";
import type { PaidInvoice } from "./transactions-ledger";
import { formatWhen, fromInvoice, fromRefund, fromXendit, LEDGER_STATUS_LABELS, LEDGER_STATUS_STYLE, LEDGER_TYPE_LABELS, type LedgerStatus, type LedgerType } from "./transactions-ledger";

export const DETAIL_CARD = "rounded-xl border border-[#e6e1ee] bg-white px-6 py-5";
/** The main card on the left, the payment details and breakdown stacked on the right, using the page's full width. */
/** Both columns end level: the left card stretches to the right column, whose last card grows to the left card. */
export const DETAIL_GRID = "grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-stretch gap-5";
export const DETAIL_SIDE = "flex flex-col gap-5 [&>section:last-child]:flex-1";
const NONE = "–";

const CATEGORIES: Record<string, string> = {
  EWALLET: "E-Wallet", VIRTUAL_ACCOUNT: "Virtual account", DIRECT_DEBIT: "Direct debit", CARDS: "Cards", QR_CODE: "QR code",
  RETAIL_OUTLET: "Retail outlet", BANK: "Bank", PAYLATER: "Pay later",
};
const SETTLEMENT: Record<string, string> = { PENDING: "Pending", EARLY_SETTLED: "Settled early", SETTLED: "Settled" };
const ORDER_REFERENCE = /^order-(\d+)(?:-\d+)?$/;

/** One labelled line, label left and value right, as on Xendit's transaction screen. */
export function Field({ label, children, copy }: { label: string; children?: ReactNode; copy?: string | null }) {
  const empty = children === null || children === undefined || children === false || children === "";
  return (
    <div data-field={label} className="flex min-h-11 items-center justify-between gap-6 border-b border-[#f0edf5] py-2.5 last:border-b-0">
      <dt className="shrink-0 text-[13px] font-semibold uppercase tracking-wide text-[#3f3a4d]">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1 text-right text-sm text-[#1f1a2e]">
        <span className="min-w-0 break-all">{empty ? NONE : children}</span>
        {copy && <CopyValue value={copy} label={label.toLowerCase()} />}
      </dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={DETAIL_CARD}>
      <h2 className="pb-1 text-[15px] font-semibold text-[#1f1a2e]">{title}</h2>
      <dl>{children}</dl>
    </section>
  );
}

function Header({ amount, status, children, testMode, statusLabel, statusTone }: {
  amount: number; status: LedgerStatus; children: ReactNode; testMode?: boolean;
  /** A refund names where it stands with Xendit instead of the ledger's three statuses. */
  statusLabel?: string; statusTone?: string;
}) {
  return (
    <section aria-label="Transaction" className={DETAIL_CARD}>
      <div className="flex items-start justify-between gap-4 pb-2">
        <div className="space-y-1">
          <p className="text-sm font-medium text-[#6e6680]">Transaction amount</p>
          <p className="text-3xl font-semibold tabular-nums text-[#1f1a2e]">{formatPesos(amount)}</p>
        </div>
        <div className="flex items-center gap-2">
          {testMode && <span className="rounded-md border border-[#e4ddee] bg-[#f6f3fa] px-2 py-0.5 text-sm font-medium text-[#5b2a86]">Test mode</span>}
          <span className={cn("rounded-md border px-2 py-0.5 text-sm font-medium", statusTone ?? LEDGER_STATUS_STYLE[status])}>{statusLabel ?? LEDGER_STATUS_LABELS[status]}</span>
        </div>
      </div>
      <dl>{children}</dl>
    </section>
  );
}

/** A plain function, not a component, so a line with no Order reads as empty ("–"). */
function orderLink(order: TransactionOrder | null, reference: string | null): ReactNode {
  if (order) return <Link href={`/orders/${order.id}`} className="font-medium text-[#5b2a86] hover:underline">Order #{order.id}</Link>;
  const named = reference ? ORDER_REFERENCE.exec(reference) : null;
  return named ? <>Order #{named[1]} (no longer in CREOMS)</> : null;
}

function OrderBreakdown({ order }: { order: TransactionOrder }) {
  return (
    <>
      <Field label="Order subtotal">{formatPesos(order.subtotal)}</Field>
      <Field label="Delivery fee">{formatPesos(order.deliveryFee)}</Field>
    </>
  );
}

/**
 * The Order behind the transaction: what was ordered and its totals, with a link to the Order. Shown on every
 * transaction that belongs to an Order that still exists.
 */
export function OrderSummary({ order, title = "Order summary", className, titleClassName }: {
  order: TransactionOrder;
  /** "Order details" on the Delivery page, which uses its own card and heading look. */
  title?: string; className?: string; titleClassName?: string;
}) {
  return (
    <section aria-label={title} className={className ?? DETAIL_CARD}>
      <div className="flex items-center justify-between gap-4 pb-3">
        <h2 className={titleClassName ?? "text-[15px] font-semibold text-[#1f1a2e]"}>{title}</h2>
        <Link href={`/orders/${order.id}`} prefetch className="inline-flex items-center gap-0.5 text-sm font-medium text-[#5b2a86] hover:underline">
          View order<ChevronRight aria-hidden className="size-4" />
        </Link>
      </div>
      <div className="flex items-center justify-between gap-4 border-b border-[#f0edf5] pb-3">
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-semibold text-[#5b2a86]">Order #{order.id}</p>
          <p className="truncate text-[13px] text-[#1f1a2e]">{order.customerName}</p>
          <p className="text-xs text-[#6e6680]">
            {formatWhen(order.createdAt)} · {orderLabel(order.fulfillmentMethod)} · {orderLabel(order.paymentMethod)}
          </p>
        </div>
        <StatusPill order={order} />
      </div>
      <ul aria-label="Items" className="space-y-1.5 border-b border-[#f0edf5] py-3">
        {order.lines.map((line, i) => (
          <li key={line.id ?? i} className="flex justify-between gap-4 text-sm text-[#1f1a2e]">
            <span className="min-w-0">
              {line.product}{line.size ? <span className="text-[#6e6680]"> · {line.size}</span> : null}
              <span className="text-[#6e6680]"> × {line.quantity}</span>
            </span>
            <span className="shrink-0 tabular-nums">{formatPesos(line.price * line.quantity)}</span>
          </li>
        ))}
        {order.lines.length === 0 && <li className="text-sm text-[#6e6680]">No items recorded.</li>}
      </ul>
      <dl className="space-y-1.5 pt-3 text-sm">
        <div className="flex justify-between gap-4 text-[#6e6680]"><dt>Subtotal</dt><dd className="tabular-nums">{formatPesos(order.subtotal)}</dd></div>
        <div className="flex justify-between gap-4 text-[#6e6680]"><dt>Delivery fee</dt><dd className="tabular-nums">{formatPesos(order.deliveryFee)}</dd></div>
        <div className="flex justify-between gap-4 font-semibold text-[#1f1a2e]"><dt>Total</dt><dd className="tabular-nums">{formatPesos(order.total)}</dd></div>
      </dl>
    </section>
  );
}

/** A Xendit transaction, read live from Xendit through the storefront, with the Order it pays when there is one. */
export function XenditTransactionView({ transaction: t, payment, testMode, order }: {
  transaction: XenditTransactionDetail; payment: XenditPaymentDetail | null; testMode: boolean; order: TransactionOrder | null;
}) {
  const entry = fromXendit(t);
  const category = t.channelCategory ? CATEGORIES[t.channelCategory.toUpperCase()] ?? t.channelCategory : null;
  const fee = t.fee;
  return (
    <div className={DETAIL_GRID}>
      <Header amount={t.amountInCentavos} status={entry.status} testMode={testMode}>
        <Field label="Type">{LEDGER_TYPE_LABELS[entry.type as LedgerType]}</Field>
        <Field label="Channel category">{category}</Field>
        <Field label="Channel">
          {t.channelCode ? <PaymentMethodLogo method={entry.method} logo={entry.logo}
            label={`${entry.channel}${entry.channel !== t.channelCode ? ` (${t.channelCode})` : ""}`} /> : null}
        </Field>
        <Field label="Reference ID" copy={t.referenceId}>{t.referenceId}</Field>
        <Field label="Order">{orderLink(order, t.referenceId)}</Field>
        {order && <Field label="Customer">{order.customerName}</Field>}
        <Field label="Payment request ID" copy={t.paymentRequestId}>{t.paymentRequestId}</Field>
        <Field label="Product ID" copy={t.productId}>{t.productId}</Field>
        <Field label="Capture ID" copy={t.captureId}>{t.captureId}</Field>
        <Field label="Payment link ID" copy={t.paymentLinkId}>{t.paymentLinkId}</Field>
        {t.reusablePaymentLinkId && <Field label="Reusable payment link ID" copy={t.reusablePaymentLinkId}>{t.reusablePaymentLinkId}</Field>}
        <Field label="Estimated settlement date (GMT+8)">{t.estimatedSettlementAt && formatWhen(t.estimatedSettlementAt)}</Field>
        <Field label="Settlement status">{t.settlementStatus && (SETTLEMENT[t.settlementStatus.toUpperCase()] ?? t.settlementStatus)}</Field>
        <Field label="Transaction ID" copy={t.id}>{t.id}</Field>
        <Field label="Created (GMT+8)">{formatWhen(t.createdAt)}</Field>
        <Field label="Updated (GMT+8)">{t.updatedAt && formatWhen(t.updatedAt)}</Field>
        <Field label="Description">{payment?.description}</Field>
      </Header>

      <div className={DETAIL_SIDE}>
        {order && <OrderSummary order={order} />}
        <Section title={category ?? "Payment details"}>
          <Field label="Payer account">{payment?.payerAccountLast4 ? `•••• ${payment.payerAccountLast4}` : t.accountIdentifier}</Field>
          <Field label="Partner receipt ID" copy={payment?.receiptId}>{payment?.receiptId}</Field>
          <Field label="Payment ID" copy={payment?.paymentId}>{payment?.paymentId}</Field>
          <Field label="Partner">{payment?.issuerName ?? t.channelCode}</Field>
        </Section>

        <Section title="Transaction breakdown">
          {order && <OrderBreakdown order={order} />}
          <Field label="Transaction amount">{formatPesos(t.amountInCentavos)}</Field>
          <Field label="Xendit fee">{fee && `−${formatPesos(fee.xenditFeeInCentavos)}`}</Field>
          <Field label="VAT">{fee && `−${formatPesos(fee.vatInCentavos)}`}</Field>
          {fee && fee.withholdingTaxInCentavos + fee.thirdPartyWithholdingTaxInCentavos > 0 && (
            <Field label="Withholding tax">−{formatPesos(fee.withholdingTaxInCentavos + fee.thirdPartyWithholdingTaxInCentavos)}</Field>
          )}
          <Field label="Net amount">{t.netAmountInCentavos !== null && formatPesos(t.netAmountInCentavos)}</Field>
        </Section>
      </div>
    </div>
  );
}

/**
 * Cash on Delivery: no provider, so the Order's own record is the transaction. Collected on delivery, or still out with
 * the courier (Pending, for the Order's total).
 */
export function CodTransactionView({ order }: { order: TransactionOrder }) {
  const cod = order.cod;
  const amount = cod ? cod.amount : order.total;
  return (
    <div className={DETAIL_GRID}>
      <Header amount={amount} status={cod ? "successful" : "pending"}>
        <Field label="Type">{LEDGER_TYPE_LABELS.cod}</Field>
        <Field label="Channel category">Cash</Field>
        <Field label="Channel">Cash on delivery</Field>
        <Field label="Reference ID" copy={`order-${order.id}`}>order-{order.id}</Field>
        <Field label="Order">{orderLink(order, null)}</Field>
        <Field label="Customer">{order.customerName}</Field>
        <Field label="Collected (GMT+8)">{cod ? formatWhen(cod.at) : "Not yet collected"}</Field>
        <Field label="Collected by">{cod ? cod.byName : "Not yet collected"}</Field>
        <Field label="Order placed (GMT+8)">{formatWhen(order.createdAt)}</Field>
      </Header>
      <div className={DETAIL_SIDE}>
        <OrderSummary order={order} />
        <Section title="Transaction breakdown">
          <OrderBreakdown order={order} />
          <Field label="Order total">{formatPesos(order.total)}</Field>
          <Field label={cod ? "Cash collected" : "Cash to collect"}>{formatPesos(amount)}</Field>
        </Section>
      </div>
    </div>
  );
}

/**
 * An online payment from the shop's own records: Xendit's paid invoice as its webhook reported it. Xendit's fees and
 * settlement are on Xendit's own transaction line, linked when the last Sync with Xendit saved one for this Order.
 */
export function InvoiceTransactionView({ invoice, order, xenditLineId }: {
  invoice: PaidInvoice; order: TransactionOrder | null; xenditLineId: string | null;
}) {
  const entry = fromInvoice(invoice);
  return (
    <div className={DETAIL_GRID}>
      <Header amount={invoice.amount} status="successful">
        <Field label="Type">{LEDGER_TYPE_LABELS.payment}</Field>
        <Field label="Channel">
          {invoice.channel ? <PaymentMethodLogo method={entry.method} logo={entry.logo}
            label={`${entry.channel}${entry.channel !== invoice.channel ? ` (${invoice.channel})` : ""}`} /> : null}
        </Field>
        <Field label="Reference ID" copy={entry.reference}>{entry.reference}</Field>
        <Field label="Order">{orderLink(order, entry.reference)}</Field>
        {order && <Field label="Customer">{order.customerName}</Field>}
        <Field label="Xendit invoice ID" copy={invoice.invoiceId}>{invoice.invoiceId}</Field>
        <Field label="Paid (GMT+8)">{formatWhen(invoice.paidAt)}</Field>
        <Field label="Xendit transaction">
          {xenditLineId
            ? <Link href={`/transactions/${encodeURIComponent(xenditLineId)}`} className="font-medium text-[#5b2a86] hover:underline">{xenditLineId}</Link>
            : "Not in the shop's copy yet; it shows after a Sync with Xendit"}
        </Field>
      </Header>
      <div className={DETAIL_SIDE}>
        {order && <OrderSummary order={order} />}
        <Section title="Transaction breakdown">
          {order && <OrderBreakdown order={order} />}
          <Field label="Amount paid">{formatPesos(invoice.amount)}</Field>
          <Field label="Xendit fee">On Xendit&apos;s transaction line</Field>
        </Section>
      </div>
    </div>
  );
}

/** The states a Manager can act on: check one on its way, retry or record one that failed or waits for an account. */
const ACTIONABLE: readonly string[] = ["pending", "failed", "waiting-destination"];

const SOURCE_WORDS: Record<NonNullable<RefundRow["source"]>, string> = {
  return: "Return", cancellation: "Cancelled Order", "dispatched-cancellation": "Cancelled after dispatch",
};

/**
 * A refund Xendit has no line for yet (waiting for the Customer's account, on its way, failed, or sent by hand), from
 * the storefront's record. A Manager keeps the refund's actions here, as on the Refund tab.
 */
export function RefundTransactionView({ refund, order, canOpenReturns, canManage }: {
  refund: RefundRow; order: TransactionOrder | null; canOpenReturns: boolean; canManage: boolean;
}) {
  const entry = fromRefund(refund);
  const state = refundState(refund);
  const target = canOpenReturns && refund.returnId !== null ? `/refund-requests/${refund.returnId}` : `/orders/${refund.orderId}`;
  return (
    <div className={DETAIL_GRID}>
      <Header amount={refund.amountInCentavos} status={entry.status} statusLabel={REFUND_STATE_LABEL[state]} statusTone={REFUND_STATE_TONE[state]}>
        <Field label="Type">{LEDGER_TYPE_LABELS.refund}</Field>
        <Field label="Refund for">
          <Link href={target} className="font-medium text-[#5b2a86] hover:underline">{refund.number}</Link>
        </Field>
        {refund.source && <Field label="Source">{SOURCE_WORDS[refund.source]}</Field>}
        <Field label="Channel">
          {refund.method ? <PaymentMethodLogo method={entry.method} logo={entry.logo} label={entry.channel} /> : null}
        </Field>
        <Field label="Reference ID" copy={refund.reference}>{refund.reference}</Field>
        <Field label="Order">{orderLink(order, `order-${refund.orderId}`)}</Field>
        <Field label="Customer">{refund.customer}</Field>
        <Field label="Approved by">{refund.settledBy}</Field>
        {refund.refundId && <Field label="Refund ID" copy={refund.refundId}>{refund.refundId}</Field>}
        <Field label="Created (GMT+8)">{refund.createdAt && formatWhen(refund.createdAt)}</Field>
        <Field label={state === "succeeded" || state === "manual-done" ? "Sent (GMT+8)" : "Updated (GMT+8)"}>{formatWhen(refund.refundedAt)}</Field>
        {refund.failureReason && <Field label="Why it failed">{refund.failureReason}</Field>}
      </Header>
      <div className={DETAIL_SIDE}>
        {order && <OrderSummary order={order} />}
        {canManage && refund.refundId && ACTIONABLE.includes(state) && (
          <section aria-label="Refund actions" className={DETAIL_CARD}>
            <h2 className="pb-1 text-[15px] font-semibold text-[#1f1a2e]">Refund actions</h2>
            <RefundRowActions refundId={refund.refundId} status={state} rail={refund.rail} />
          </section>
        )}
      </div>
    </div>
  );
}
