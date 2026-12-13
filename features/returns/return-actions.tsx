"use client";

import { CharCount } from "@/components/ui/char-count";
import { useState } from "react";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { OrderActionDialog } from "@/features/orders/action-dialog";

import type { ApprovalView } from "@/features/approvals/view";
import { waitingLabel, WAITING } from "@/features/approvals/view";
import { formatPesos } from "@/features/customer-profiles/format";
import { refundDestination } from "@/features/orders/payment-methods";
import { requiredMark } from "@/lib/required";
import type { ShopRole } from "@/lib/portal/roles";
import { approveReturn, declineReturn, decideReturn, keepReturnRejected, markReturnGoodsReceived, reopenReturn, type ReturnOutcome } from "./actions";
import { refundReturnByHand } from "./refund-return-actions";
import { MarkRefundedDialog } from "./mark-refunded";
import type { RefundAccount } from "./refund-account-view";
import { RequestApproval, RequestDecision, RequestLotCheckReview } from "./request-approval";
import { NO_REJECT_CHOICE, RejectReason, rejectReasonText, type RejectChoice } from "./reject-reason";
import type { ReturnResolution, ReturnStatus } from "./returns";

type Step = "approve" | "decline" | "receive" | "refund";

/**
 * The steps a Return in this state offers; mirrors the checks `decide` makes on the server. Returns are refund-only
 * (owner's decision, 2026-12-06), so an old Return approved for a replacement has no step left here.
 */
export function availableSteps(
  status: ReturnStatus,
  goodsRequired: boolean | null,
  finalResolution: ReturnResolution | null,
): Step[] {
  if (status === "requested") return ["approve", "decline"];
  const finish: Step[] = finalResolution === "refund" ? ["refund"] : [];
  if (status === "approved") return goodsRequired === true ? ["receive"] : goodsRequired === false ? finish : [];
  if (status === "goods received") return finish;

  return [];
}

/** Only an approved request adds an argument, so everyday calls stay as they were. */
const withApproval = (approvalId?: string) => (approvalId ? [{ approvalId }] : []);

/** Carries out a Staff request a Manager approved. Nothing comes back since 2026-12-06, so it is a refund without the goods. */
function Approve({ id, number, approvalId }: { id: number; number: string; approvalId?: string }) {
  return (
    <OrderActionDialog
      trigger="Approve"
      title={`Approve ${number}?`}
      description="The Customer is told the request is approved for a refund. Nothing needs to come back."
      confirm="Approve refund"
      busy="Approving…"
      run={() => approveReturn(id, false, "refund", ...withApproval(approvalId))}
      successMessage={`${number} approved.`}
    />
  );
}

function Decline({ id, number, approvalId }: { id: number; number: string; approvalId?: string }) {
  const [reason, setReason] = useState<RejectChoice>(NO_REJECT_CHOICE);

  return (
    <OrderActionDialog
      trigger="Reject"
      tone="destructive"
      title={`Reject ${number}?`}
      description="The Customer is told why. A rejected request cannot be reopened."
      confirm="Reject request"
      busy="Rejecting…"
      keepLabel="Keep request"
      disabled={!rejectReasonText(reason)}
      run={() => declineReturn(id, rejectReasonText(reason), ...withApproval(approvalId))}
      successMessage={`${number} rejected.`}
    >
      <RejectReason id={`decline-${id}`} value={reason} onChange={setReason} />
    </OrderActionDialog>
  );
}

/** What the Figma "Issue refund" dialog shows about the Return being refunded. */
export interface RefundContext {
  customerName: string; amount: number; paymentMethod: string; items: { name: string; quantity: number }[];
  /** The Order's Delivery fee when a Manager may include it in this refund (wrong or defective item, not refunded yet); 0 otherwise. */
  deliveryFee?: number;
  /** Where the Manager sends it by hand (2026-12-13), in full; null when unknown or for Staff. */
  account?: RefundAccount | null;
}

/**
 * The refund itself (owner's decision, 2026-12-13): the Manager sends the money outside the system to the Customer's
 * account, then marks it Refunded with the amount sent, the reference number and the screenshot. That also opens the IMS
 * write-off for goods that do not come back, as before. Money moved, so it waits for the server (no optimistic update).
 */
function RefundByHand({ id, number, approvalId, context, canIncludeFee }: { id: number; number: string; approvalId?: string; context?: RefundContext; canIncludeFee?: boolean }) {
  const [includeFee, setIncludeFee] = useState(false);
  const [feeReason, setFeeReason] = useState("");
  const fee = canIncludeFee ? context?.deliveryFee ?? 0 : 0;
  const amount = (context?.amount ?? 0) + (includeFee ? fee : 0);
  return (
    <MarkRefundedDialog
      id={`return-${id}`}
      title={`Mark ${number} Refunded?`}
      approvedInCentavos={amount}
      account={context?.account ?? null}
      module="Returns"
      run={async (input) => {
        if (includeFee && !feeReason.trim()) return { ok: false as const, reason: "Say why the Delivery fee comes back." };
        return refundReturnByHand(id, input, includeFee ? feeReason : undefined, approvalId ? { approvalId } : {});
      }}
      successMessage={`${number} is Refunded. The Customer is emailed with the reference number.`}
    >
      {fee > 0 && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={includeFee} onChange={(event) => setIncludeFee(event.target.checked)} />
            Also refund the Delivery fee ({formatPesos(fee)})
          </label>
          {includeFee && (
            <div className="space-y-1.5">
              <Label required htmlFor={`refund-fee-reason-${id}`} className="text-[13px] font-medium text-foreground">Why the Delivery fee comes back</Label>
              <Textarea id={`refund-fee-reason-${id}`} aria-required value={feeReason} maxLength={500} rows={2} onChange={(event) => setFeeReason(event.target.value)} className="resize-none" />
              <CharCount value={feeReason} max={500} />
            </div>
          )}
        </div>
      )}
    </MarkRefundedDialog>
  );
}

/** Where Staff's check of a Requested Return stands, for the Manager deciding it. */
function StaffCheck({ request }: { request: ApprovalView }) {
  const check = request.check;
  return (
    <div className="space-y-1 rounded-lg border border-[#e4e4e7] px-3 py-2.5 text-sm text-[#18181b]">
      <p className="text-[13px] font-medium text-[#27272a]">Checked by {request.requesterName}</p>
      {check && (
        <>
          <p>{check.inWindow ? "✓ Requested within the Refund window" : "✗ Requested after the Refund window closed"}</p>
          <p>{check.photoSupportsReason ? "✓ The photo supports the reason" : "✗ The photo does not clearly support the reason"}</p>
          {check.batchCodeMatches !== undefined && <p>{check.batchCodeMatches ? "✓ Lot code visible and matches" : "✗ Lot code missing or different"}</p>}
          {check.expiryMatches !== undefined && <p>{check.expiryMatches ? "✓ Expiry date visible and matches" : "✗ Expiry date missing or different"}</p>}
          {check.cause && <p className="font-medium">{check.cause === "courier-damage" ? "Cause: courier damage after handover (not covered)" : "Cause: product fault (covered)"}</p>}
        </>
      )}
      {request.reason && <p className="text-[#52525b]">“{request.reason}”</p>}
    </div>
  );
}

const OUTCOMES: [ReturnOutcome, string][] = [["reject", "Reject"], ["refund", "Refund"]];

/**
 * Figma "Decide return": the Manager picks one outcome. Reject needs a reason, picked from the list or written under
 * Other, which the Customer sees. Refund is sent by hand (2026-12-13); nothing comes back and nothing is replaced (owner's
 * decisions, 2026-12-06). Never optimistic: a Manager's decision waits for the server.
 */
function DecideReturn({ id, number, paymentMethod, request }: {
  id: number; number: string; paymentMethod?: string; request?: ApprovalView;
}) {
  // Starts on Refund, what the Customer asked for.
  const [outcome, setOutcome] = useState<ReturnOutcome>("refund");
  const [reason, setReason] = useState<RejectChoice>(NO_REJECT_CHOICE);
  const destination = paymentMethod ? refundDestination(paymentMethod) : null;
  const ready = outcome === "refund" || rejectReasonText(reason).length > 0;

  return (
    <OrderActionDialog
      trigger="Decide request"
      title={`Decide ${number}`}
      description="Reject or refund. The store tells the Customer."
      confirm={outcome === "reject" ? "Reject request" : "Approve refund"}
      busy="Saving…"
      tone={outcome === "reject" ? "destructive" : "primary"}
      disabled={!ready}
      run={() => decideReturn(id, outcome === "reject" ? { outcome, reason: rejectReasonText(reason) } : { outcome: "refund", goodsRequired: false })}
      successMessage={outcome === "reject" ? `${number} rejected.` : `${number} approved.`}
    >
      {request && <StaffCheck request={request} />}
      <fieldset className="space-y-2">
        <legend className={`text-[13px] font-medium text-foreground ${requiredMark}`}>Decision</legend>
        {OUTCOMES.map(([value, label]) => {
          const hint = value === "reject" ? "Pick the reason the Customer will see."
            : `You send it by hand${destination ? ` (paid by ${destination})` : ""} to the Customer's account, then mark it Refunded. Nothing needs to come back.`;
          return (
            <label key={value} className="flex items-start gap-2 text-[#1f1a2e]">
              <input type="radio" className="mt-1" name={`outcome-${id}`} checked={outcome === value} onChange={() => setOutcome(value)} />
              <span>
                <span className="block font-medium">{label}</span>
                <span className="block text-xs text-[#6e6680]">{hint}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      {outcome === "reject" && <RejectReason id={`decide-${id}`} value={reason} onChange={setReason} />}
      <p className="text-xs text-[#6e6680]">Replacements are not offered. A Customer who wants a new one places a new Order.</p>
    </OrderActionDialog>
  );
}

/**
 * A Manager sends a Return the Lot check rejected back to Pending Review with a note (2026-12-08); the Customer is told it
 * is being reviewed again, and the Manager then decides it as usual. Never optimistic.
 */
function ReopenForReview({ id, number, request }: { id: number; number: string; request?: ApprovalView }) {
  const [note, setNote] = useState("");
  return (
    <OrderActionDialog
      trigger="Reopen for review"
      title={`Reopen ${number} for review?`}
      description="It goes back to Pending Review and the Customer is told it is being reviewed again. You then decide it as usual."
      confirm="Reopen" busy="Reopening…"
      disabled={!note.trim()}
      run={() => reopenReturn(id, note)}
      successMessage={`${number} is back in Pending Review.`}
    >
      {request && <ReviewRequest request={request} />}
      <div className="space-y-1.5">
        <Label required htmlFor={`reopen-note-${id}`} className="text-[13px] font-medium text-foreground">Note</Label>
        <Textarea id={`reopen-note-${id}`} aria-required value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)}
          placeholder="Why it is reviewed again. Saved in the Return's history." />
        <CharCount value={note} max={1000} />
      </div>
    </OrderActionDialog>
  );
}

/** A Manager keeps the Lot check's rejection: Staff's request is declined with the reason; the Return is unchanged. */
function KeepRejected({ id, number, request }: { id: number; number: string; request: ApprovalView }) {
  const [reason, setReason] = useState("");
  return (
    <OrderActionDialog
      trigger="Keep rejected"
      tone="destructive"
      title={`Keep ${number} rejected?`}
      description={`${request.requesterName} is told why. The Customer is not told anything new.`}
      confirm="Keep rejected" busy="Saving…" keepLabel="Back"
      disabled={!reason.trim()}
      run={() => keepReturnRejected(id, reason)}
      successMessage={`${number} stays rejected.`}
    >
      <ReviewRequest request={request} />
      <div className="space-y-1.5">
        <Label required htmlFor={`keep-reason-${id}`} className="text-[13px] font-medium text-foreground">Reason for {request.requesterName}</Label>
        <Textarea id={`keep-reason-${id}`} aria-required value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
        <CharCount value={reason} max={1000} />
      </div>
    </OrderActionDialog>
  );
}

/** Staff's note asking a Manager to review a Lot-check rejection. */
function ReviewRequest({ request }: { request: ApprovalView }) {
  return (
    <div className="space-y-1 rounded-lg border border-[#e4e4e7] px-3 py-2.5 text-sm text-[#18181b]">
      <p className="text-[13px] font-medium text-[#27272a]">{request.requesterName} asked for a review</p>
      {request.reason && <p className="whitespace-pre-wrap text-[#52525b]">“{request.reason}”</p>}
    </div>
  );
}

const PILL = "rounded-full bg-[#fdf1d8] px-3 py-1 text-xs font-medium text-[#8a5a00]";

/** The Return's next steps, each behind a confirm dialog; refusals and uncertain answers surface as an error toast. */
export function ReturnActions({
  id,
  number,
  status,
  goodsRequired,
  preferredResolution,
  finalResolution,
  role = "manager",
  requests = [],
  refund,
  inWindow = true,
  reasonLabel = "",
  label,
  lotCheckRejected = false,
}: {
  id: number;
  number: string;
  status: ReturnStatus;
  goodsRequired: boolean | null;
  preferredResolution: ReturnResolution;
  finalResolution: ReturnResolution | null;
  role?: ShopRole | null;
  /** This Return's approval requests visible to the viewer. */
  requests?: ApprovalView[];
  /** What the Issue refund dialog shows; without it the dialog is the plain confirmation. */
  refund?: RefundContext;
  /** Whether the Customer asked inside the Refund window, worked out on the server. */
  inWindow?: boolean;
  /** The Customer's reason, as Staff read it. */
  reasonLabel?: string;
  /** The batch code and expiry date from the label, for Staff's QA check. */
  label?: { batchCode: string | null; expiryDate: string | null };
  /** Rejected by the automatic Lot check (and no person since), so it can be sent for review (2026-12-08). */
  lotCheckRejected?: boolean;
}) {
  const steps = availableSteps(status, goodsRequired, finalResolution);
  if (role === null) return <p className="text-sm text-[#71717a]">View only</p>;
  const waiting = requests.find((r) => WAITING.includes(r.status));
  const ready = (action: string) => requests.find((r) => r.status === "approved" && r.action === action)?.id;
  const gated = steps.filter((s) => s !== "receive");
  const decideRequest = requests.find((r) => r.action === "return.decide" && WAITING.includes(r.status));
  if (status === "declined" && lotCheckRejected) {
    const reviewRequest = requests.find((r) => r.action === "return.reopen" && WAITING.includes(r.status));
    if (role === "staff") {
      return reviewRequest
        ? <span className={PILL}>{waitingLabel(reviewRequest.status)}</span>
        : <RequestLotCheckReview id={id} number={number} />;
    }
    return (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {reviewRequest && <span className={PILL}>{reviewRequest.requesterName} asked for a review</span>}
        {reviewRequest && <KeepRejected id={id} number={number} request={reviewRequest} />}
        <ReopenForReview id={id} number={number} request={reviewRequest} />
      </div>
    );
  }
  if (role === "staff" && status === "requested") {
    // Staff never pick the outcome. An older approved step request can still be carried out.
    const finishable = gated.filter((s) => ready(`return.${s}`));
    return (
      <div className="flex flex-col items-end gap-2">
        {waiting && <span className="rounded-full bg-[#fdf1d8] px-3 py-1 text-xs font-medium text-[#8a5a00]">{waitingLabel(waiting.status)}</span>}
        <div className="flex items-center gap-2">
          {finishable.includes("approve") && <Approve id={id} number={number} approvalId={ready("return.approve")} />}
          {finishable.includes("decline") && <Decline id={id} number={number} approvalId={ready("return.decline")} />}
          {!waiting && finishable.length === 0 && <RequestDecision id={id} number={number} inWindow={inWindow} reason={reasonLabel} label={label} />}
        </div>
      </div>
    );
  }
  if (role === "staff") {
    const finishable = gated.filter((s) => ready(`return.${s}`));
    return (
      <div className="flex flex-col items-end gap-2">
        {waiting && <span className="rounded-full bg-[#fdf1d8] px-3 py-1 text-xs font-medium text-[#8a5a00]">{waitingLabel(waiting.status)}</span>}
        <div className="flex items-center gap-2">
          {steps.includes("receive") && (
            <OrderActionDialog trigger="Mark goods received" title={`Mark goods received for ${number}?`} description="Confirm the returned goods have reached the store."
              confirm="Mark received" busy="Saving…" run={() => markReturnGoodsReceived(id)} successMessage={`${number} marked goods received.`} />
          )}
          {/* Refunds are sent by hand by a Manager (2026-12-13); an approved Staff request waits for one. */}
          {finishable.includes("refund") && <span className={PILL}>Approved · a Manager sends the refund</span>}
          {finishable.includes("approve") && <Approve id={id} number={number} approvalId={ready("return.approve")} />}
          {finishable.includes("decline") && <Decline id={id} number={number} approvalId={ready("return.decline")} />}
          {!waiting && gated.length > 0 && finishable.length === 0 && <RequestApproval id={id} number={number} steps={gated as ("approve" | "decline" | "refund")[]} />}
        </div>
      </div>
    );
  }

  // An approved refund request (from Staff, or left from the old CEO step) is carried out with its approval.
  const refundApproved = ready("return.refund");
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {decideRequest && <span className="rounded-full bg-[#fdf1d8] px-3 py-1 text-xs font-medium text-[#8a5a00]">{decideRequest.requesterName} asked you to decide</span>}
      {status === "requested" && <DecideReturn id={id} number={number} paymentMethod={refund?.paymentMethod} request={decideRequest} />}
      {steps.includes("receive") && (
        <OrderActionDialog
          trigger="Mark goods received"
          title={`Mark goods received for ${number}?`}
          description="Confirm the returned goods have reached the store."
          confirm="Mark received"
          busy="Saving…"
          run={() => markReturnGoodsReceived(id)}
          successMessage={`${number} marked goods received.`}
        />
      )}
      {steps.includes("refund") && <RefundByHand id={id} number={number} approvalId={refundApproved} context={refund} canIncludeFee />}
    </div>
  );
}
