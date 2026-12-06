"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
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
import { defaultMessage, historySummary, REASON_CHOICES, openAttempt, type FailedAttempt, type NextStep } from "./failed-delivery";
import { changeFailedDelivery, rebookLalamove, sendRedeliveryFee } from "./failed-delivery-actions";
import type { RedeliveryFee } from "@/lib/storefront";
import { COD_ENABLED } from "./payment-methods";

export interface FailedDeliveryOrder {
  id: number; status: string; customerName: string; paymentMethod: string; total: number;
  lines: { product: string; quantity: number }[];
}

type StaffStep = Exclude<NextStep, "await-customer">;

/** The redelivery fee and the Ticket CREOMS opened, for a failure Lalamove reported. */
export interface Redelivery { fee: RedeliveryFee | null; feeError: string | null; ticketId: number | null }

const STEPS: { value: StaffStep; title: string; text: string }[] = [
  { value: "rebook", title: "Re-deliver", text: "Book a courier again once the stock is checked." },
  { value: "request-cancellation", title: "Cancel the order", text: "Records that the Customer's Order should be cancelled; a Manager approves that separately." },
];

/** Reason and next step are local choices, so they react at once. Saving sends the Customer a message, so it waits for the server. */
function RecordForm({ order }: { order: FailedDeliveryOrder }) {
  const first = order.customerName.split(" ")[0] || "there";
  const [reason, setReason] = useState<string>(REASON_CHOICES[0]);
  const [step, setStep] = useState<StaffStep>("rebook");
  const [message, setMessage] = useState(() => defaultMessage(first, order.id, "rebook"));
  const [edited, setEdited] = useState(false);
  // One reference per attempt: a retry after a timeout reuses it, so the storefront never records it twice.
  const attemptId = useRef(crypto.randomUUID());

  function chooseStep(next: StaffStep) {
    setStep(next);
    if (!edited) setMessage(defaultMessage(first, order.id, next));
  }

  return (
    <section className={CARD} aria-label="Record the failed delivery">
      <h2 className={CARD_TITLE}>What happened</h2>
      <fieldset className="space-y-2">
        <legend id="failed-reason" className={cn("text-[13px] font-medium text-[#18181b]", requiredMark)}>Reason</legend>
        <ToggleGroup type="single" variant="chip" aria-labelledby="failed-reason" aria-required value={reason}
          onValueChange={(v) => v && setReason(v)} className="flex-wrap justify-start gap-2">
          {REASON_CHOICES.map((value) => (
            <ToggleGroupItem key={value} value={value} className="text-[13px]">{value}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className={cn("text-[13px] font-medium text-[#18181b]", requiredMark)}>What do we do now?</legend>
        {STEPS.map((s) => (
          <label key={s.value} className={`flex items-start gap-2.5 rounded-[10px] border px-3 py-2.5 ${step === s.value ? "border-[#8b5cf6] bg-[#f5f0ff]" : "border-[#e4e4e7] bg-white"}`}>
            <input type="radio" name="next-step" checked={step === s.value} onChange={() => chooseStep(s.value)} className="mt-1" />
            <span><span className="block text-sm font-medium text-[#18181b]">{s.title}</span><span className="block text-xs text-[#71717a]">{s.text}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="space-y-1.5">
        <Label required htmlFor="failed-message" className="text-[13px] font-medium text-[#18181b]">Message to {first}</Label>
        <Textarea id="failed-message" aria-required value={message} onChange={(e) => { setMessage(e.target.value); setEdited(true); }} />
      </div>
      <OrderActionDialog
        trigger="Save and send message"
        triggerClassName="w-full"
        title={`Save the failed delivery of Order #${order.id}?`}
        description={`${first} is emailed this message. The Order stays dispatched.`}
        confirm="Save and send" busy="Saving…"
        disabled={!message.trim()}
        run={() => changeFailedDelivery(order.id, { action: "record", attemptId: attemptId.current, reason, nextStep: step, customerMessage: message.trim() })}
        successMessage={`Failed delivery saved. ${first} was sent the message.`}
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
      trigger="Re-deliver…"
      title={`Book a new courier for Order #${order.id}?`}
      description="The Customer is told the new booking. Do this before any stock is written off."
      confirm="Re-deliver" busy="Booking…"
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
          <Textarea id="writeoff-reason" aria-required={staff} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why the goods cannot be sold" />
        </div>
      )}
    </OrderActionDialog>
  );
}

const FEE_STATUS: Record<RedeliveryFee["status"], { label: string; className: string }> = {
  waiting: { label: "Waiting for payment", className: "bg-[#fdf1d8] text-[#8a5a00]" },
  paid: { label: "Paid", className: "bg-[#e1f5ee] text-[#0f6e56]" },
  expired: { label: "Expired unpaid", className: "bg-[#f4f4f5] text-[#52525b]" },
};

/**
 * A Manager sends the Customer a Xendit pay link for a fresh Lalamove quote; Staff see "Request approval" (owner's decision,
 * 2026-12-06). Moves money, so it waits for the server with a spinner. The goods check is required first.
 */
function SendFee({ order, role, approval }: { order: FailedDeliveryOrder; role: ShopRole | null; approval: { approvalId?: string; waiting: boolean } }) {
  const [checked, setChecked] = useState(false);
  const [reason, setReason] = useState("");
  const staff = role === "staff";
  if (staff && approval.waiting && !approval.approvalId) {
    return <span className="rounded-full bg-[#fdf1d8] px-3 py-1 text-xs font-medium text-[#8a5a00]">Waiting for approval</span>;
  }
  const request = staff && !approval.approvalId;
  const first = order.customerName.split(" ")[0] || "the Customer";
  return (
    <OrderActionDialog
      trigger={request ? "Request approval…" : "Send redelivery fee…"}
      title={request ? `Ask a Manager to send ${first} the redelivery fee` : `Send ${first} the redelivery fee for Order #${order.id}?`}
      description={`Lalamove quotes the same pin again, and ${first} is emailed a Xendit pay link for that fee, valid for 24 hours. A new rider is booked once it is paid.`}
      confirm={request ? "Send request" : "Send pay link"} busy={request ? "Sending…" : "Sending pay link…"}
      disabled={!checked || (request && !reason.trim())}
      run={async () => {
        const result = await sendRedeliveryFee(order.id, { goodsChecked: checked }, { reason, approvalId: approval.approvalId });
        return request && !result.ok && result.reason === "Waiting for approval" ? { ok: true as const } : result;
      }}
      successMessage={request ? "Sent to a Manager. The Order shows Waiting for approval." : `Pay link sent to ${first}.`}
    >
      <label className="flex items-start gap-2.5 text-sm text-[#18181b]">
        <Checkbox checked={checked} onCheckedChange={(v) => setChecked(v === true)} aria-required className="mt-0.5" />
        <span>The products are back with us and still good to send (not spoiled, damaged or near expiry).</span>
      </label>
      {request && (
        <div className="space-y-1.5">
          <Label htmlFor="fee-reason" required className="text-[13px] font-medium text-foreground">Reason</Label>
          <Textarea id="fee-reason" aria-required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: the Customer asked us to deliver it again" />
        </div>
      )}
    </OrderActionDialog>
  );
}

/** Books Lalamove again for the Customer's pin once the redelivery fee is paid. An outside effect: waits for Lalamove. */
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

/** What Lalamove reported and where the Customer's choice stands: the Ticket, a refund request, or the redelivery fee. */
function LalamoveReport({ order, attempt, role, redelivery, approval }: {
  order: FailedDeliveryOrder; attempt: FailedAttempt; role: ShopRole | null; redelivery: Redelivery; approval: { approvalId?: string; waiting: boolean };
}) {
  const can = role === "staff" || role === "manager";
  const { fee } = redelivery;
  const live = fee && fee.status !== "expired" ? fee : null;
  const first = order.customerName.split(" ")[0] || "The Customer";
  return (
    <section className={CARD} aria-label="Lalamove's report">
      <h2 className={CARD_TITLE}>Lalamove could not deliver it</h2>
      <p className="text-sm text-[#3f3f46]">
        {attempt.reason} · reported by Lalamove on {formatDate(new Date(attempt.createdAt))}.
        {redelivery.ticketId !== null && <> The team helps {first} on <Link href={`/tickets/${redelivery.ticketId}`} className="text-[#5b2a86]">TKT-{redelivery.ticketId}</Link>.</>}
      </p>
      <p className="text-xs text-[#71717a]">
        {first} can request a refund from their order page; it waits in Approvals as a cancellation after dispatch, and the delivery fee is kept. Or they ask for a redelivery and pay a new delivery fee first.
      </p>
      {fee && (
        <dl className="grid grid-cols-3 gap-3 rounded-[10px] bg-[#fafafa] p-3 text-sm text-[#18181b]" aria-label="Redelivery fee">
          <div><dt className="text-xs text-[#71717a]">Redelivery fee</dt><dd className="font-medium">{formatPesos(fee.amountInCentavos)}</dd></div>
          <div><dt className="text-xs text-[#71717a]">Status</dt><dd><span className={cn("rounded-full px-2.5 py-[3px] text-xs font-medium", FEE_STATUS[fee.status].className)}>{FEE_STATUS[fee.status].label}</span></dd></div>
          <div><dt className="text-xs text-[#71717a]">{fee.status === "paid" ? "Paid on" : "Link expires"}</dt><dd className="font-medium">{formatDate(new Date(fee.status === "paid" && fee.paidAt ? fee.paidAt : fee.expiresAt))}</dd></div>
          <p className="col-span-3 text-xs text-[#71717a]">Sent by {fee.requestedByName}. {fee.status === "waiting" && <a href={fee.invoiceUrl} target="_blank" rel="noreferrer" className="text-[#5b2a86]">Open the pay link</a>}</p>
        </dl>
      )}
      {redelivery.feeError && <p className="text-xs text-[#b42318]">The redelivery fee could not be read: {redelivery.feeError}</p>}
      {!can ? <p className="text-xs text-[#71717a]">View only.</p> : (
        <div className="flex flex-wrap items-center gap-2">
          {attempt.nextStep === "rebook" ? <RebookLalamove order={order} />
            : !live && attempt.nextStep === "await-customer" && <SendFee order={order} role={role} approval={approval} />}
        </div>
      )}
    </section>
  );
}

function Outcome({ order, attempt, role, writeOff }: { order: FailedDeliveryOrder; attempt: FailedAttempt; role: ShopRole | null; writeOff: { approvalId?: string; waiting: boolean } }) {
  const can = role === "staff" || role === "manager";
  return (
    <section className={CARD} aria-label="Outcome">
      <h2 className={CARD_TITLE}>What happens to the goods?</h2>
      <p className="text-sm text-[#3f3f46]">
        {attempt.reason} · {attempt.source === "lalamove" ? "reported by Lalamove" : `recorded by ${attempt.staffName}`} on {formatDate(new Date(attempt.createdAt))}. Next step:{" "}
        {attempt.nextStep === "rebook" ? "re-deliver" : attempt.nextStep === "await-customer" ? "wait for the Customer's choice" : "cancel the Order"}.
      </p>
      {attempt.disposition ? (
        <p className="rounded-[10px] bg-[#e1f5ee] p-3 text-sm text-[#0f6e56]">
          {attempt.disposition === "restock" ? "The goods went back to stock." : "The goods were written off."}
        </p>
      ) : !can ? (
        <p className="text-xs text-[#71717a]">View only.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {attempt.nextStep === "rebook" && <Rebook order={order} attempt={attempt} />}
          <Restock order={order} attempt={attempt} />
          <WriteOff order={order} attempt={attempt} role={role} writeOff={writeOff} />
        </div>
      )}
      {attempt.nextStep === "request-cancellation" && (
        <p className="text-xs text-[#71717a]">
          Cancellation is requested from <Link href={`/orders/${order.id}`} className="text-[#5b2a86]">the Order</Link>. Nothing is cancelled or refunded here.
        </p>
      )}
    </section>
  );
}

/** Built from the Figma "Fulfilment · Failed delivery" frame, using only what the storefront and IMS tell CREOMS. */
export function FailedDeliveryView({ order, attempts, role, writeOff, redelivery = { fee: null, feeError: null, ticketId: null }, feeApproval = { waiting: false } }: {
  order: FailedDeliveryOrder; attempts: FailedAttempt[]; role: ShopRole | null; writeOff: { approvalId?: string; waiting: boolean };
  redelivery?: Redelivery; feeApproval?: { approvalId?: string; waiting: boolean };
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
          {open?.source === "lalamove" && <LalamoveReport order={order} attempt={open} role={role} redelivery={redelivery} approval={feeApproval} />}
          {open ? <Outcome order={order} attempt={open} role={role} writeOff={writeOff} />
            : !dispatched ? <section className={CARD}><p className="text-sm text-[#6e6680]">Only a dispatched Delivery Order can have a failed delivery.</p></section>
            : !can ? <section className={CARD}><p className="text-sm text-[#6e6680]">View only. Staff and Managers record failed deliveries.</p></section>
            : <RecordForm order={order} />}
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
