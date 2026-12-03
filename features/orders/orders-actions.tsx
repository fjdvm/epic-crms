"use client";

import Link from "next/link";
import { Check, X } from "lucide-react";
import { useState } from "react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { orderLabel } from "@/features/customer-profiles/rules";
import { NumericInput } from "@/components/ui/numeric-input";
import { Label } from "@/components/ui/label";
import { formatPesos, parsePesos } from "@/features/customer-profiles/format";
import type { ShopRole } from "@/lib/portal/roles";

import { OrderActionDialog, type ChangeResult } from "./action-dialog";
import { cancelOrder, quoteDeliveryFee, rejectOrder } from "./actions";
import { restartCancelledOrderRefund } from "./refund-actions";
import { recordAskGcashFirst } from "./cod-actions";
import { CodConfirmPanel, type CodFlagLine } from "./cod-confirm";
import type { CodChoice } from "./cod-flags";
import { CancelReasonField, useCancelReason } from "./cancel-reason-field";
import { CANCELLABLE_STATUSES, type OrderDetail } from "./orders";

/** With flags, Staff must pick what to do first; "ask for GCash" leaves the Order as it is and only logs the choice. */
function useCodChoice(order: OrderDetail, flags: readonly CodFlagLine[], confirmRun: (choice?: CodChoice) => Promise<ChangeResult>, confirmed: string) {
  const [choice, setChoice] = useState<CodChoice | null>(null);
  const flagged = flags.length > 0;
  const asking = choice === "ask-gcash";
  return {
    disabled: flagged && choice === null,
    run: () => (asking ? recordAskGcashFirst(order.id) : confirmRun(flagged ? choice ?? undefined : undefined)),
    successMessage: asking ? `Order #${order.id} left as it is. Ask the Customer to pay by GCash first.` : confirmed,
    panel: flagged ? <CodConfirmPanel flags={flags} choice={choice} onChoose={setChoice} /> : null,
    flagged,
    asking,
  };
}

/** Subtotal − Approved Discount + Delivery Fee = Total, shown before Confirm Order; the Delivery fee is "—" until Staff enter it. */
function TotalFormula({ order, fee }: { order: OrderDetail; fee: number | null }) {
  const total = fee === null ? null : order.subtotal - order.discount + fee;
  return (
    <dl role="group" aria-label="Order total" className="grid grid-cols-[repeat(4,auto)] items-end gap-x-3 text-sm text-[#1f1a2e]">
      <div><dt className="text-xs text-[#6e6680]">Subtotal</dt><dd>{formatPesos(order.subtotal)}</dd></div>
      <div><dt className="text-xs text-[#6e6680]">− Approved discount</dt><dd>{formatPesos(order.discount)}</dd></div>
      <div><dt className="text-xs text-[#6e6680]">+ Delivery fee{order.freeDelivery?.qualifies ? " (Free delivery)" : ""}</dt><dd>{fee === null ? "—" : formatPesos(fee)}</dd></div>
      <div className="font-medium"><dt className="text-xs font-normal text-[#6e6680]">= Total</dt><dd>{total === null ? "—" : formatPesos(total)}</dd></div>
    </dl>
  );
}

/** What Staff check before confirming: who ordered, what, and where it goes. */
function OrderSummary({ order }: { order: OrderDetail }) {
  const a = order.address;
  return (
    <section aria-label="Order details" className="space-y-2 border border-[#e4e1ea] bg-[#faf9fc] p-3 text-sm text-[#1f1a2e]">
      <p><span className="text-xs text-[#6e6680]">Customer</span><br />{order.customer.name}</p>
      <ul className="space-y-0.5">
        {order.lines.map((line, i) => (
          <li className="flex justify-between gap-3" key={line.id ?? i}>
            <span>{line.product} · {line.size} × {line.quantity}</span><span>{formatPesos(line.price * line.quantity)}</span>
          </li>
        ))}
      </ul>
      {a ? <p><span className="text-xs text-[#6e6680]">Delivery address</span><br />{[a.street, a.barangay, a.city, a.province, a.postalCode].filter(Boolean).join(", ")}</p> : null}
    </section>
  );
}

/** Staff's request to a Manager is the expected answer, not a refusal. */
const sentForApproval = (result: ChangeResult): ChangeResult => (!result.ok && result.reason === "Waiting for approval" ? { ok: true } : result);

/**
 * Turning a placed Order down is a Manager's decision (owner's decision, 2026-12-04): a Manager rejects it at once; Staff ask a
 * Manager with the reason the Customer will be shown. Never optimistic: the storefront releases stock and emails the Customer.
 */
function RejectOrder({ order, role }: { order: OrderDetail; role?: ShopRole | null }) {
  const { reason, setReason, filled } = useCancelReason();
  const field = <CancelReasonField id="reject-reason" orderId={order.id} kind="reject" value={reason} onChange={setReason} placeholder="For example, we cannot deliver to this address" />;
  if (role !== "manager") {
    return (
      <OrderActionDialog
        trigger="Request approval to reject…"
        triggerVariant="outline"
        title={`Ask a Manager to reject Order #${order.id}?`}
        description="Rejecting cancels the Order and releases its stock, so a Manager decides. Say why; the Customer is told your reason once a Manager approves."
        confirm="Send request"
        busy="Sending…"
        disabled={!filled}
        run={async () => sentForApproval(await rejectOrder(order.id, reason.text, reason.aiDrafted))}
        successMessage="Sent to a Manager. The Order is rejected once they approve."
      >
        {field}
      </OrderActionDialog>
    );
  }
  return (
    <OrderActionDialog
      trigger={<><X aria-hidden className="size-4" />Reject</>}
      title={`Reject Order #${order.id}?`}
      description="The Order is cancelled and its stock is released. The Customer is told your reason."
      confirm="Reject order"
      busy="Rejecting…"
      keepLabel="Keep order"
      tone="destructive"
      disabled={!filled}
      run={() => rejectOrder(order.id, reason.text, reason.aiDrafted)}
      successMessage={`Order #${order.id} rejected.`}
    >
      {field}
    </OrderActionDialog>
  );
}

function QuoteFee({ order, flags }: { order: OrderDetail; flags: readonly CodFlagLine[] }) {
  // The Customer saw a live Lalamove fee at checkout: Staff confirm with exactly that, so the total never surprises them.
  const quoted = typeof order.lalamoveQuote === "number" ? order.lalamoveQuote : null;
  const [typed, setText] = useState("");
  const text = quoted !== null ? (quoted / 100).toFixed(2) : typed;
  const accounts = order.paymentAccounts ?? [];
  const [picked, setAccountId] = useState<string>("");
  // One account needs no choice; with several, Staff pick.
  const accountId = picked || (accounts.length === 1 ? accounts[0].id : "");
  const free = order.freeDelivery?.qualifies === true;
  const fee = free ? 0 : parsePesos(text);
  const cod = useCodChoice(order, flags, (choice) => quoteDeliveryFee(order.id, fee as number, order.subtotal - order.discount + (fee as number), choice, accountId || undefined), `Order #${order.id} confirmed with a ${formatPesos(fee ?? 0)} Delivery fee.`);

  return (
    <OrderActionDialog
      trigger={<><Check aria-hidden className="size-4" />{free ? "Confirm free delivery" : "Confirm"}</>}
      title={`Confirm Order #${order.id}?`}
      description={free ? "This Order qualifies for free delivery. Confirming it charges no Delivery fee." : quoted !== null ? "The Delivery fee is the Lalamove quote the Customer saw at checkout. Confirming sends the Customer an email with the total to pay." : "Enter the Delivery fee. Confirming sends the Customer an email with the total to pay."}
      confirm={cod.asking ? "Save" : cod.flagged ? "Save & continue" : "Confirm order"}
      busy={cod.asking ? "Saving…" : "Confirming…"}
      disabled={cod.disabled || (!cod.asking && (fee === null || (accounts.length > 0 && !accountId)))}
      run={cod.run}
      successMessage={cod.successMessage}
    >
      <OrderSummary order={order} />
      {cod.panel}
      {accounts.length > 0 && (
        <div className="space-y-1.5">
          <Label required htmlFor="payment-account" className="text-[13px] font-medium text-foreground">Payment account</Label>
          <Select value={accountId} onValueChange={setAccountId}>
            <SelectTrigger id="payment-account" aria-required aria-label="Payment account"><SelectValue placeholder="Choose an account" /></SelectTrigger>
            <SelectContent>
              {accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.label} · {a.accountName} · {a.maskedNumber}</SelectItem>)}
            </SelectContent>
          </Select>
          <p className="text-xs text-[#71717a]">Only {orderLabel(order.paymentMethod)} accounts are listed, because that is how the Customer chose to pay.</p>
        </div>
      )}
      <div className="space-y-1.5">
        <Label required htmlFor="delivery-fee" className="text-[13px] font-medium text-foreground">
          Delivery fee to charge (₱)
        </Label>
        <NumericInput
          id="delivery-fee" aria-required
          kind="peso"
          autoComplete="off"
          placeholder="0.00"
          value={free ? "0.00" : text}
          readOnly={free || quoted !== null}
          disabled={free || quoted !== null}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={!free && text !== "" && fee === null}
        />
        {free && <p className="text-xs font-medium text-[#1e6b3a]">Free delivery · the fee is locked at ₱0.00.</p>}
        {!free && text !== "" && fee === null && (
          <p className="text-xs text-[#b91c1c]">Enter an amount in pesos, like 150 or 150.50.</p>
        )}
        {!free && quoted !== null && <p className="text-xs font-medium text-[#4a2373]" data-testid="lalamove-quote">Live Lalamove quote from checkout · locked at {formatPesos(quoted)}.</p>}
        {!free && quoted === null && <p className="text-xs text-[#71717a]">Customers see this as the final delivery fee.</p>}
      </div>
      <TotalFormula order={order} fee={fee} />
    </OrderActionDialog>
  );
}

/** Cancelling an unpaid Order moves no money, so Staff cancel it directly, saying why. */
/** Cancelling an Order that is not paid yet is a Manager's decision too (owner's decision, 2026-12-04); Staff ask a Manager. */
function CancelUnpaidOrder({ order, role }: { order: OrderDetail; role?: ShopRole | null }) {
  const { reason, setReason, filled } = useCancelReason();
  const field = <CancelReasonField id={`cancel-reason-${order.id}`} orderId={order.id} kind="cancel" value={reason} onChange={setReason} />;
  if (role !== "manager") {
    return (
      <OrderActionDialog
        trigger="Request approval to cancel…"
        triggerVariant="outline"
        title={`Ask a Manager to cancel Order #${order.id}?`}
        description="Cancelling cannot be undone, so a Manager decides. Say why; the Customer is told your reason once a Manager approves."
        confirm="Send request"
        busy="Sending…"
        disabled={!filled}
        run={async () => sentForApproval(await cancelOrder(order.id, reason.text, reason.aiDrafted))}
        successMessage="Sent to a Manager. The Order is cancelled once they approve."
      >
        {field}
      </OrderActionDialog>
    );
  }
  return (
    <OrderActionDialog
      trigger="Cancel order"
      title={`Cancel Order #${order.id}?`}
      description="This cannot be undone."
      confirm="Cancel order"
      busy="Cancelling…"
      keepLabel="Keep order"
      tone="destructive"
      disabled={!filled}
      run={() => cancelOrder(order.id, reason.text, reason.aiDrafted)}
      successMessage={`Order #${order.id} cancelled.`}
    >
      {field}
    </OrderActionDialog>
  );
}

/**
 * Cancelling a paid Order refunds the Customer through Xendit, so it is a Manager's decision and never optimistic: a
 * Manager cancels and refunds (spinner until the storefront confirms); Staff ask a Manager with a reason.
 */
function CancelPaidOrder({ order, role }: { order: OrderDetail; role?: ShopRole | null }) {
  const { reason, setReason, filled } = useCancelReason();
  const amount = formatPesos(order.subtotal - order.discount + (order.deliveryFee ?? 0));
  if (role === "manager") {
    return (
      <OrderActionDialog
        trigger="Cancel and refund"
        title={`Cancel Order #${order.id} and refund ${amount}?`}
        description={`The Customer already paid. Xendit sends ${amount} back to how they paid, and they are emailed. This cannot be undone.`}
        confirm={`Cancel and refund ${amount}`}
        busy="Cancelling and refunding…"
        keepLabel="Keep order"
        tone="destructive"
        disabled={!filled}
        run={async () => {
          const result = await cancelOrder(order.id, reason.text, reason.aiDrafted);
          // Cancelled, but the refund could not start: say so plainly, so a Manager starts it from the Order.
          return result.ok && "refundError" in result && result.refundError ? { ok: false as const, reason: result.refundError } : result;
        }}
        successMessage={`Order #${order.id} cancelled. ${amount} is on its way back to the Customer; follow it in Transactions.`}
      >
        <CancelReasonField id={`cancel-paid-reason-${order.id}`} orderId={order.id} kind="cancel-paid" value={reason} onChange={setReason} />
      </OrderActionDialog>
    );
  }
  return (
    <OrderActionDialog
      trigger="Request approval…"
      triggerVariant="outline"
      title={`Ask a Manager to cancel Order #${order.id}?`}
      description={`The Customer already paid ${amount}. Cancelling refunds them, so a Manager decides. Say why.`}
      confirm="Send request"
      busy="Sending…"
      disabled={!filled}
      run={async () => {
        const result = await cancelOrder(order.id, reason.text, reason.aiDrafted);
        // A waiting request is the expected answer here, not a refusal.
        return !result.ok && result.reason === "Waiting for approval" ? { ok: true as const } : result;
      }}
      successMessage="Sent to a Manager. The Order is cancelled and refunded once they approve."
    >
      <CancelReasonField id={`cancel-paid-reason-${order.id}`} orderId={order.id} kind="cancel-paid" value={reason} onChange={setReason} />
    </OrderActionDialog>
  );
}

const REFUND_STATE: Record<string, string> = {
  "waiting-destination": "waiting for the Customer to give an account", pending: "on its way back through Xendit", succeeded: "sent", failed: "refused by Xendit", "manual-done": "sent by hand",
};

/** A cancelled paid Order: where its refund stands, and a Manager's Start refund when it never started. */
function CancelledRefund({ order, role }: { order: OrderDetail; role?: ShopRole | null }) {
  const refund = order.cancellationRefund;
  if (refund) {
    return (
      <p role="note" aria-label="Refund" className="text-sm text-[#6e6680]">
        Refund of {formatPesos(refund.amount)}: {REFUND_STATE[refund.status] ?? refund.status}.{refund.failureReason ? ` ${refund.failureReason}` : ""}{" "}
        <Link href="/transactions" className="font-medium text-[#5b2a86]">Open Transactions</Link>
      </p>
    );
  }
  if (role !== "manager") return <p role="note" className="text-sm text-[#8a5a00]">This paid Order was cancelled but its refund has not started. A Manager starts it.</p>;
  return (
    <OrderActionDialog
      trigger="Start refund"
      title={`Start the refund for Order #${order.id}?`}
      description="The Order was cancelled but its refund did not start. Xendit sends what is left to refund back to how the Customer paid. It never refunds twice."
      confirm="Start refund" busy="Refunding…"
      run={() => restartCancelledOrderRefund(order.id)}
      successMessage="The refund is on its way. Follow it in Transactions."
    />
  );
}

/** The Orders Module's actions: quote a Delivery fee, and cancel. */
export function OrdersActions({ order, codFlags = [], role, cancelOffered = false }: {
  order: OrderDetail;
  codFlags?: readonly CodFlagLine[];
  role?: ShopRole | null;
  /** The viewer also holds Fulfilment, so the header already offers "Cancel order…" on a dispatched Order. */
  cancelOffered?: boolean;
}) {
  if (order.status === "cancelled" && order.paidAt) return <CancelledRefund order={order} role={role} />;
  if (order.status === "dispatched") {
    return cancelOffered ? null : <p className="text-sm text-[#6e6680]">A dispatched Order cannot be cancelled.</p>;
  }

  const placed = order.status === "placed";
  const waitingForId = order.seniorPwd?.status === "pending";

  // Pay first (online through Xendit): the Customer fixed the amounts at checkout, so there is nothing to confirm or quote.
  const waitingForXendit = order.status === "confirmed" && order.onlinePayment != null && order.paidBy === null && !order.onlinePayment.needsManagerReview;

  return (
    <>
      {waitingForXendit && (
        <p role="note" aria-label="Waiting for Xendit payment" className="text-sm text-[#6e6680]">
          Waiting for the Customer to pay through Xendit. Nothing to confirm: the Order moves to packing once Xendit confirms the money.
        </p>
      )}
      {CANCELLABLE_STATUSES.includes(order.status) && order.paidAt && <CancelPaidOrder order={order} role={role} />}
      {CANCELLABLE_STATUSES.includes(order.status) && !order.paidAt && !(placed && !waitingForId && order.deliveryFee === null) && (
        <CancelUnpaidOrder order={order} role={role} />
      )}
      {waitingForId && (placed || order.deliveryFee === null) && (
        <p role="note" aria-label="Senior/PWD review first" className="text-sm text-[#8a5a00]">
          {role === "manager" ? (
            <>
              Review the Customer&apos;s Senior/PWD ID before confirming or quoting this Order.{" "}
              <Link href="/approvals?type=id-check" className="font-medium text-[#5b2a86]">Review the ID</Link>
            </>
          ) : "A Manager reviews the Customer's Senior/PWD ID before this Order can be confirmed or quoted."}
        </p>
      )}
      {!waitingForId && order.deliveryFee === null && CANCELLABLE_STATUSES.includes(order.status) && <QuoteFee order={order} flags={codFlags} />}
      {placed && !waitingForId && order.deliveryFee === null && <RejectOrder order={order} role={role} />}
    </>
  );
}
