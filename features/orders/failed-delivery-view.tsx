"use client";

import { CharCount } from "@/components/ui/char-count";
import Link from "next/link";
import { useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, formatPesos } from "@/features/customer-profiles/format";
import type { ShopRole } from "@/lib/portal/roles";
import { CARD, CARD_TITLE } from "@/features/tickets/ticket-detail";
import { requiredMark } from "@/lib/required";
import { cn } from "@/lib/utils";

import { OrderActionDialog } from "./action-dialog";
import { CUSTOMER_CAUSED, defaultMessage, isUnreachable, historySummary, REASON_CHOICES, openAttempt, type FailedAttempt } from "./failed-delivery";
import { changeFailedDelivery, rebookLalamove, type OldRedeliveryFee } from "./failed-delivery-actions";
import type { CancellationState } from "./cancellation-state";
import { COD_ENABLED } from "./payment-methods";
import { FieldError, invalidProps } from "@/components/ui/field-error";
import { CUSTOMER_MESSAGE_MAX } from "./failed-delivery-limits";

export interface FailedDeliveryOrder {
  id: number; status: string; customerName: string; paymentMethod: string; total: number;
  lines: { product: string; quantity: number }[];
}

/** The Ticket CREOMS opened for a Lalamove-reported failure, and any redelivery fees sent before 2026-12-07 (history). */
export interface FailedDeliveryExtras { ticketId: number | null; oldFees: OldRedeliveryFee[] }

/**
 * The reason is a local choice, so it reacts at once. There is no redelivery (owner's decision, 2026-12-07): saving opens the
 * Order's cancellation with refund for a Manager, except Recipient unreachable, which waits for the Customer's refund request
 * or Ticket. Saving sends the Customer a message (and may open an Approval), so it waits for the server.
 */
function RecordForm({ order }: { order: FailedDeliveryOrder }) {
  const first = order.customerName.split(" ")[0] || "there";
  const [reason, setReason] = useState<string>(REASON_CHOICES[0]);
  const [message, setMessage] = useState(() => defaultMessage(first, order.id, "request-cancellation", REASON_CHOICES[0]));
  // Choosing a reason swaps in its default message, unless Staff already edited the text.
  const [edited, setEdited] = useState(false);
  const pickReason = (value: string) => {
    setReason(value);
    if (!edited) setMessage(defaultMessage(first, order.id, "request-cancellation", value));
  };
  // One reference per attempt: a retry after a timeout reuses it, so the storefront never records it twice.
  const attemptId = useRef(crypto.randomUUID());
  const refund = CUSTOMER_CAUSED.has(reason) ? "The refund keeps the delivery fee, because the Customer caused it." : "The refund is in full.";
  const unreachable = isUnreachable(reason);
  // Said under the field as Staff type, the same limit the server holds, so a long message never travels to be refused.
  const messageError = message.trim().length > CUSTOMER_MESSAGE_MAX
    ? `Keep the message to the Customer to ${CUSTOMER_MESSAGE_MAX.toLocaleString("en-PH")} characters or fewer.` : null;

  return (
    <section className={CARD} aria-label="Record the failed delivery">
      <h2 className={CARD_TITLE}>What happened</h2>
      <fieldset className="space-y-2">
        <legend id="failed-reason" className={cn("text-[13px] font-medium text-[#18181b]", requiredMark)}>Reason</legend>
        <ToggleGroup type="single" variant="chip" aria-labelledby="failed-reason" aria-required value={reason}
          onValueChange={(v) => v && pickReason(v)} className="flex-wrap justify-start gap-2">
          {REASON_CHOICES.map((value) => (
            <ToggleGroupItem key={value} value={value} className="text-[13px]">{value}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </fieldset>
      <p className="rounded-[10px] bg-[#fafafa] p-3 text-xs text-[#52525b]" data-testid="failed-next-step">
        {unreachable
          ? "Next step: waiting for the Customer's refund request or Ticket. Nothing is cancelled or refunded."
          : <>Next step: the Order&apos;s cancellation with refund waits for a Manager in Approvals. {refund}</>}
      </p>
      <div className="space-y-1.5">
        <Label required htmlFor="failed-message" className="text-[13px] font-medium text-[#18181b]">Message to {first}</Label>
        <Textarea maxLength={CUSTOMER_MESSAGE_MAX} id="failed-message" aria-required value={message} onChange={(e) => { setEdited(true); setMessage(e.target.value); }}
          {...invalidProps("failed-message-error", messageError)} />
        <CharCount value={message} max={CUSTOMER_MESSAGE_MAX} />
        <FieldError id="failed-message-error" message={messageError} />
      </div>
      <OrderActionDialog
        trigger="Save and send message"
        triggerClassName="w-full"
        title={`Save the failed delivery of Order #${order.id}?`}
        description={unreachable
          ? `${first} is emailed this message. Nothing is cancelled or refunded: it waits for ${first}'s refund request or Ticket.`
          : `${first} is emailed this message, and the cancellation with refund goes to a Manager. Nothing is refunded until a Manager approves.`}
        confirm="Save and send" busy="Saving…"
        disabled={!message.trim() || messageError !== null}
        run={() => changeFailedDelivery(order.id, { action: "record", attemptId: attemptId.current, reason, nextStep: "request-cancellation", customerMessage: message.trim() })}
        successMessage={unreachable
          ? `Failed delivery saved. ${first} was sent the message; nothing is cancelled until they ask for a refund.`
          : `Failed delivery saved. The cancellation is waiting for a Manager, and ${first} was sent the message.`}
      >
        <p className="text-[#3f3f46]">Reason: <span className="font-medium">{reason}</span></p>
        <p className="whitespace-pre-wrap rounded-[10px] bg-[#fafafa] p-3 text-[13px] text-[#18181b]">{message}</p>
      </OrderActionDialog>
    </section>
  );
}

function Rebook({ order, attempt }: { order: FailedDeliveryOrder; attempt: FailedAttempt }) {
  const [courier, setCourier] = useState<"Lalamove" | "Grab">("Lalamove");
  const [url, setUrl] = useState("");
  const valid = /^https:\/\/\S+$/.test(url.trim());
  return (
    <OrderActionDialog
      trigger="Book another courier…"
      title={`Book a new courier for Order #${order.id}?`}
      description="The Customer is told the new booking. Do this before any stock is written off."
      confirm="Book courier" busy="Booking…"
      disabled={!valid}
      run={() => changeFailedDelivery(order.id, { action: "rebook", attemptId: attempt.id, courier: { name: courier, trackingUrl: url.trim() } })}
      successMessage={`Order #${order.id} is out for delivery again.`}
    >
      <div className="space-y-1.5">
        <Label required htmlFor="rebook-courier" className="text-[13px] font-medium text-foreground">Courier</Label>
        <Select value={courier} onValueChange={(v) => setCourier(v as "Lalamove" | "Grab")}>
          <SelectTrigger id="rebook-courier" aria-required><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="Lalamove">Lalamove</SelectItem>
            <SelectItem value="Grab">Grab</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label required htmlFor="rebook-link" className="text-[13px] font-medium text-foreground">Booking share link</Label>
        <Input id="rebook-link" aria-required placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
      </div>
    </OrderActionDialog>
  );
}

function Restock({ order, attempt }: { order: FailedDeliveryOrder; attempt: FailedAttempt }) {
  return (
    <OrderActionDialog
      trigger="Back to stock…"
      title={`Put Order #${order.id}'s goods back in stock?`}
      description="Check the goods are still safe to sell first. The stock system is updated, so this waits for it to answer."
      confirm="Back to stock" busy="Restocking…"
      run={() => changeFailedDelivery(order.id, { action: "restock", attemptId: attempt.id })}
      successMessage="The goods are back in stock."
    />
  );
}

/** Staff cannot write off: they ask a Manager and see "Request approval". Waits for the server either way. */
function WriteOff({ order, attempt, role, writeOff }: { order: FailedDeliveryOrder; attempt: FailedAttempt; role: ShopRole | null; writeOff: { approvalId?: string; waiting: boolean } }) {
  const [reason, setReason] = useState("");
  const staff = role === "staff";
  if (staff && writeOff.waiting && !writeOff.approvalId) {
    return <span className="rounded-full bg-[#fdf1d8] px-3 py-1 text-xs font-medium text-[#8a5a00]">Waiting for approval</span>;
  }
  const request = staff && !writeOff.approvalId;
  return (
    <OrderActionDialog
      trigger={request ? "Request approval…" : "Write off…"}
      tone="destructive"
      title={request ? `Ask a Manager to write off Order #${order.id}'s goods` : `Write off Order #${order.id}'s goods?`}
      description={`The goods are recorded as a loss and cannot go back to stock afterwards.`}
      confirm={request ? "Send request" : "Write off"} busy={request ? "Sending…" : "Writing off…"}
      disabled={!writeOff.approvalId && staff && !reason.trim()}
      run={async () => {
        const result = await changeFailedDelivery(order.id, { action: "write-off", attemptId: attempt.id }, { reason, approvalId: writeOff.approvalId });
        return request && !result.ok && result.reason === "Waiting for approval" ? { ok: true as const } : result;
      }}
      successMessage={request ? "Sent to a Manager. The Order shows Waiting for approval." : "The goods were written off."}
    >
      {!writeOff.approvalId && (
        <div className="space-y-1.5">
          <Label htmlFor="writeoff-reason" required={staff} className="text-[13px] font-medium text-foreground">Reason</Label>
          <Textarea maxLength={500} id="writeoff-reason" aria-required={staff} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why the goods cannot be sold" />
          <CharCount value={reason} max={500} />
        </div>
      )}
    </OrderActionDialog>
  );
}

const FEE_STATUS: Record<OldRedeliveryFee["status"], { label: string; className: string }> = {
  waiting: { label: "Link not paid", className: "bg-[#f4f4f5] text-[#52525b]" },
  paid: { label: "Paid", className: "bg-[#e1f5ee] text-[#0f6e56]" },
  expired: { label: "Expired unpaid", className: "bg-[#f4f4f5] text-[#52525b]" },
};

/** Redelivery fees sent on 2026-12-06, before redelivery was retired: read-only history, with any late payment flagged. */
function OldFees({ fees }: { fees: OldRedeliveryFee[] }) {
  if (fees.length === 0) return null;
  return (
    <section className={CARD} aria-label="Earlier redelivery fees">
      <h2 className={CARD_TITLE}>Earlier redelivery fees</h2>
      <p className="text-xs text-[#71717a]">Sent before redelivery ended on 7 December 2026. No new fee is sent.</p>
      <ul className="space-y-2 text-sm text-[#18181b]">
        {fees.map((fee) => (
          <li key={fee.id} className="space-y-1.5 rounded-[10px] bg-[#fafafa] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{formatPesos(fee.amountInCentavos)}</span>
              <span className={cn("rounded-full px-2.5 py-[3px] text-xs font-medium", FEE_STATUS[fee.status].className)}>{FEE_STATUS[fee.status].label}</span>
              <span className="text-xs text-[#71717a]">Sent by {fee.requestedByName}{fee.paidAt ? ` · paid ${formatDate(new Date(fee.paidAt))}` : ""}</span>
            </div>
            {fee.needsManagerReview && (
              <p data-testid="old-fee-review" className="rounded-lg bg-[#fdf1d8] p-2 text-xs font-medium text-[#8a5a00]">
                Paid after redelivery ended, so no rider was booked. A Manager must review it and refund it in the Xendit dashboard.
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Books Lalamove again for an older attempt set to rebook (before 2026-12-07). An outside effect: waits for Lalamove. */
function RebookLalamove({ order }: { order: FailedDeliveryOrder }) {
  return (
    <OrderActionDialog
      trigger="Book Lalamove now"
      title={`Book Lalamove again for Order #${order.id}?`}
      description="CREOMS books a new rider for the Customer's pin. The Customer is emailed the rider's details once one accepts. The shop pays any difference from the fee the Customer paid."
      confirm="Book Lalamove" busy="Booking Lalamove…"
      run={() => rebookLalamove(order.id)}
      successMessage={`Lalamove booked. Order #${order.id} is out for delivery again.`}
    />
  );
}

/** What Lalamove reported, and the Ticket CREOMS opened for the team to help the Customer. */
function LalamoveReport({ order, attempt, ticketId }: { order: FailedDeliveryOrder; attempt: FailedAttempt; ticketId: number | null }) {
  const first = order.customerName.split(" ")[0] || "The Customer";
  return (
    <section className={CARD} aria-label="Lalamove's report">
      <h2 className={CARD_TITLE}>Lalamove could not deliver it</h2>
      <p className="text-sm text-[#3f3f46]">
        {attempt.reason} · reported by Lalamove on {formatDate(new Date(attempt.createdAt))}.
        {ticketId !== null && <> The team helps {first} on <Link href={`/tickets/${ticketId}`} className="text-[#5b2a86]">TKT-{ticketId}</Link>.</>}
      </p>
    </section>
  );
}

const CANCELLATION_STATUS: Record<CancellationState["status"], string> = {
  "waiting-manager": "Cancellation waiting for a Manager",
  "waiting-ceo": "Cancellation waiting for a Manager",
  approved: "Cancellation approved, waiting for the refund and stock steps",
  declined: "Cancellation declined",
  cancelled: "Cancelled and refunded",
};

/**
 * The next step of every failure (owner's decision, 2026-12-07): the cancellation with refund, waiting
 * for a Manager. Managers open it in Approvals; Staff cannot open Approvals, so theirs links to the Order.
 */
function NextStep({ order, role, cancellation, reason }: { order: FailedDeliveryOrder; role: ShopRole | null; cancellation: CancellationState | null; reason: string }) {
  // Recipient unreachable opens no cancellation: it waits for the Customer's refund request or Ticket.
  if (!cancellation && isUnreachable(reason)) {
    return (
      <section className={CARD} aria-label="Next step">
        <h2 className={CARD_TITLE}>Next step</h2>
        <p className="text-sm text-[#3f3f46]">
          <Link href={`/orders/${order.id}`} className="font-medium text-[#5b2a86]" data-testid="cancellation-link">Waiting for the Customer: refund request or Ticket</Link>.
        </p>
        <p className="text-xs text-[#71717a]">There is no redelivery. The payment is kept until the Customer asks for a refund; a Manager then approves it.</p>
      </section>
    );
  }
  const status = cancellation?.status ?? "waiting-manager";
  const href = role === "manager" ? "/approvals?type=cancellation" : `/orders/${order.id}`;
  return (
    <section className={CARD} aria-label="Next step">
      <h2 className={CARD_TITLE}>Next step</h2>
      <p className="text-sm text-[#3f3f46]">
        <Link href={href} className="font-medium text-[#5b2a86]" data-testid="cancellation-link">{CANCELLATION_STATUS[status]}</Link>
        {status === "declined" && cancellation?.declineReason ? `: ${cancellation.declineReason}` : "."}
      </p>
      <p className="text-xs text-[#71717a]">
        There is no redelivery. {cancellation?.feeKept
          ? `The refund keeps the ${formatPesos(cancellation.feeKept.amount)} delivery fee (${cancellation.feeKept.reason}).`
          : "The refund is in full."}{" "}
        {role === "manager" ? "Approve it in Approvals." : "A Manager approves it; Staff see Request approval."}
      </p>
    </section>
  );
}

function Outcome({ order, attempt, role, writeOff, cancellation = null }: {
  order: FailedDeliveryOrder; attempt: FailedAttempt; role: ShopRole | null; writeOff: { approvalId?: string; waiting: boolean }; cancellation?: CancellationState | null;
}) {
  const can = role === "staff" || role === "manager";
  // Recipient unreachable opens no cancellation until the Customer asks for a refund (2026-12-07).
  const awaitingCustomer = attempt.nextStep !== "rebook" && isUnreachable(attempt.reason) && !cancellation;
  return (
    <section className={CARD} aria-label="Outcome">
      <h2 className={CARD_TITLE}>What happens to the goods?</h2>
      <p className="text-sm text-[#3f3f46]">
        {attempt.reason} · {attempt.source === "lalamove" ? "reported by Lalamove" : `recorded by ${attempt.staffName}`} on {formatDate(new Date(attempt.createdAt))}. Next step:{" "}
        {attempt.nextStep === "rebook" ? "book a courier again"
          : awaitingCustomer ? "waiting for the Customer's refund request or Ticket. Nothing is cancelled or refunded"
          : "cancel and refund the Order"}.
      </p>
      {attempt.disposition ? (
        <p className="rounded-[10px] bg-[#e1f5ee] p-3 text-sm text-[#0f6e56]">
          {attempt.disposition === "restock" ? "The goods went back to stock." : "The goods were written off."}
        </p>
      ) : !can ? (
        <p className="text-xs text-[#71717a]">View only.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {/* Only older attempts set to rebook; since 2026-12-07 a failure is cancelled, and no-rider goes back to To ship (#898). */}
          {attempt.nextStep === "rebook" && <><RebookLalamove order={order} /><Rebook order={order} attempt={attempt} /></>}
          <Restock order={order} attempt={attempt} />
          <WriteOff order={order} attempt={attempt} role={role} writeOff={writeOff} />
        </div>
      )}
      {attempt.nextStep !== "rebook" && !awaitingCustomer && (
        <p className="text-xs text-[#71717a]">Nothing is cancelled or refunded here: a Manager settles the cancellation, with this choice for the goods.</p>
      )}
    </section>
  );
}

/** Built from the Figma "Fulfilment · Failed delivery" frame, using only what the storefront and IMS tell CREOMS. */
export function FailedDeliveryView({ order, attempts, role, writeOff, cancellation = null, extras = { ticketId: null, oldFees: [] } }: {
  order: FailedDeliveryOrder; attempts: FailedAttempt[]; role: ShopRole | null; writeOff: { approvalId?: string; waiting: boolean };
  /** The Order's cancellation after dispatch, opened when the failure was recorded. */
  cancellation?: CancellationState | null;
  extras?: FailedDeliveryExtras;
}) {
  const open = openAttempt(attempts, order.id);
  const history = historySummary(attempts, order.id);
  const can = role === "staff" || role === "manager";
  const dispatched = order.status === "dispatched";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-semibold leading-[normal] text-[#18181b]">Failed delivery · Order #{order.id}</h1>
          <span className="rounded-full bg-[#fde8e8] px-2.5 py-[3px] text-xs font-medium text-[#b42318]">Failed delivery</span>
        </div>
        <p className="text-sm text-[#71717a]">
          {order.customerName} · {order.lines.map((l) => `${l.product} ×${l.quantity}`).join(", ")} · {formatPesos(order.total)}
        </p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          {open?.source === "lalamove" && <LalamoveReport order={order} attempt={open} ticketId={extras.ticketId} />}
          {open && open.nextStep !== "rebook" && <NextStep order={order} role={role} cancellation={cancellation} reason={open.reason} />}
          {open ? <Outcome order={order} attempt={open} role={role} writeOff={writeOff} cancellation={cancellation} />
            : !dispatched ? <section className={CARD}><p className="text-sm text-[#6e6680]">Only a dispatched Delivery Order can have a failed delivery.</p></section>
            : !can ? <section className={CARD}><p className="text-sm text-[#6e6680]">View only. Staff and Managers record failed deliveries.</p></section>
            : <RecordForm order={order} />}
          <OldFees fees={extras.oldFees} />
        </div>
        <section className={CARD} aria-label="Delivery history">
          <h2 className={CARD_TITLE}>{order.customerName.split(" ")[0]}&apos;s delivery history</h2>
          <dl className="grid grid-cols-2 gap-3 text-sm text-[#18181b]">
            <div><dt className="text-xs text-[#71717a]">Failed before</dt><dd className="font-medium">{history.failedBefore === 0 ? "None" : `${history.failedBefore} (${history.reasons.join(", ")})`}</dd></div>
            {COD_ENABLED && <div><dt className="text-xs text-[#71717a]">Refused COD</dt><dd className="font-medium">{history.refusedCod}</dd></div>}
          </dl>
          {attempts.length > 0 && (
            <ul className="space-y-1.5 text-xs text-[#71717a]">
              {attempts.map((a) => <li key={a.id}>Order #{a.orderId} · {formatDate(new Date(a.createdAt))} · {a.reason}</li>)}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
