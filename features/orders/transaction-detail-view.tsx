import Link from "next/link";
import type { ReactNode } from "react";

import { CopyValue } from "@/components/shared/copy-value";
import { formatPesos } from "@/features/customer-profiles/format";
import type { XenditPaymentDetail, XenditTransactionDetail } from "@/lib/storefront";
import { cn } from "@/lib/utils";

import type { TransactionOrder } from "./transaction-detail";
import { PaymentMethodLogo } from "./payment-method-logo";
import type { PaidInvoice } from "./transactions-ledger";
import { formatWhen, fromInvoice, fromXendit, LEDGER_STATUS_LABELS, LEDGER_STATUS_STYLE, LEDGER_TYPE_LABELS, type LedgerStatus, type LedgerType } from "./transactions-ledger";

export const DETAIL_CARD = "rounded-xl border border-[#e6e1ee] bg-white px-6 py-5";
/** The main card on the left, the payment details and breakdown stacked on the right, using the page's full width. */
export const DETAIL_GRID = "grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-start gap-5";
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

function Header({ amount, status, children, testMode }: { amount: number; status: LedgerStatus; children: ReactNode; testMode?: boolean }) {
  return (
    <section aria-label="Transaction" className={DETAIL_CARD}>
      <div className="flex items-start justify-between gap-4 pb-2">
        <div className="space-y-1">
          <p className="text-sm font-medium text-[#6e6680]">Transaction amount</p>
          <p className="text-3xl font-semibold tabular-nums text-[#1f1a2e]">{formatPesos(amount)}</p>
        </div>
        <div className="flex items-center gap-2">
          {testMode && <span className="rounded-md border border-[#e4ddee] bg-[#f6f3fa] px-2 py-0.5 text-sm font-medium text-[#5b2a86]">Test mode</span>}
          <span className={cn("rounded-md border px-2 py-0.5 text-sm font-medium", LEDGER_STATUS_STYLE[status])}>{LEDGER_STATUS_LABELS[status]}</span>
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

      <div className="space-y-5">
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

/** Cash on Delivery collected on delivery: no provider, so the Order's own record is the transaction. */
export function CodTransactionView({ order }: { order: TransactionOrder & { cod: NonNullable<TransactionOrder["cod"]> } }) {
  return (
    <div className={DETAIL_GRID}>
      <Header amount={order.cod.amount} status="successful">
        <Field label="Type">{LEDGER_TYPE_LABELS.cod}</Field>
        <Field label="Channel category">Cash</Field>
        <Field label="Channel">Cash on delivery</Field>
        <Field label="Reference ID" copy={`order-${order.id}`}>order-{order.id}</Field>
        <Field label="Order">{orderLink(order, null)}</Field>
        <Field label="Customer">{order.customerName}</Field>
        <Field label="Collected (GMT+8)">{formatWhen(order.cod.at)}</Field>
        <Field label="Collected by">{order.cod.byName}</Field>
        <Field label="Order placed (GMT+8)">{formatWhen(order.createdAt)}</Field>
      </Header>
      <Section title="Transaction breakdown">
        <OrderBreakdown order={order} />
        <Field label="Order total">{formatPesos(order.total)}</Field>
        <Field label="Cash collected">{formatPesos(order.cod.amount)}</Field>
      </Section>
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
      <Section title="Transaction breakdown">
        {order && <OrderBreakdown order={order} />}
        <Field label="Amount paid">{formatPesos(invoice.amount)}</Field>
        <Field label="Xendit fee">On Xendit&apos;s transaction line</Field>
      </Section>
    </div>
  );
}
