"use client";

import { CharCount } from "@/components/ui/char-count";
import { useState } from "react";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { OrderActionDialog } from "@/features/orders/action-dialog";
import { requiredMark } from "@/lib/required";

import { Check, X } from "lucide-react";

import { approveReturn, declineReturn, requestLotCheckReview, requestReturnDecision } from "./actions";
import { refundReturnThroughXendit } from "./xendit-refund-actions";

type Step = "approve" | "decline" | "refund";
const LABELS: Record<Step, [string, string]> = {
  approve: ["Approve the refund", "The Customer is told it is approved."],
  decline: ["Reject the return", "Customer is told why"],
  refund: ["Refund", "Sent back through Xendit to how the Customer paid."],
};

/** Figma "Dialog · Request manager approval": what Staff suggest and why. Never optimistic: a Manager decides. */
export function RequestApproval({ id, number, steps }: { id: number; number: string; steps: Step[] }) {
  const [step, setStep] = useState<Step>(steps[0]);
  const [note, setNote] = useState("");

  function run() {
    const options = { reason: note };
    if (step === "approve") return approveReturn(id, false, "refund", options);
    if (step === "decline") return declineReturn(id, note, options);
    return refundReturnThroughXendit(id, undefined, options);
  }

  return (
    <OrderActionDialog
      trigger="Request approval…"
      title="Ask a Manager to approve"
      description={`${number}. Refunds and rejections need a Manager. You can suggest one.`}
      confirm="Send request" busy="Sending…"
      disabled={!note.trim()}
      run={async () => {
        const result = await run();
        // A waiting request is the expected answer here, not a refusal.
        return !result.ok && result.reason === "Waiting for approval" ? { ok: true as const } : result;
      }}
      successMessage="Sent to a Manager. The Return stays open and shows Waiting for approval."
    >
      <fieldset className="space-y-2">
        <legend className={`text-[13px] font-medium text-foreground ${requiredMark}`}>What do you suggest?</legend>
        {steps.map((value) => (
          <label key={value} className="flex items-start gap-2 text-[#1f1a2e]">
            <input type="radio" name={`suggest-${id}`} checked={step === value} onChange={() => setStep(value)} className="mt-1" />
            <span><span className="block font-medium">{LABELS[value][0]}</span><span className="block text-xs text-[#6e6680]">{LABELS[value][1]}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="space-y-1.5">
        <Label required htmlFor={`request-note-${id}`} className="text-[13px] font-medium text-foreground">Note for the Manager</Label>
        <Textarea maxLength={1000} id={`request-note-${id}`} aria-required value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why you suggest this" />
        <CharCount value={note} max={1000} />
      </div>
    </OrderActionDialog>
  );
}

/**
 * Staff check a Requested Return and ask a Manager to pick its outcome. The window line comes from the server; Staff say
 * whether the photo supports the reason and leave a note. Never optimistic: a Manager decides.
 */
export function RequestDecision({ id, number, inWindow, reason, label }: { id: number; number: string; inWindow: boolean; reason: string;
  /** The batch code and expiry date the Customer read off the label; null on an older Return. */
  label?: { batchCode: string | null; expiryDate: string | null } }) {
  const [supports, setSupports] = useState<boolean | null>(null);
  const [note, setNote] = useState("");
  const [batchMatches, setBatchMatches] = useState(false);
  const [expiryMatches, setExpiryMatches] = useState(false);
  const [cause, setCause] = useState<"product-fault" | "courier-damage" | null>(null);

  return (
    <OrderActionDialog
      trigger="Request approval · decide return"
      title={`Ask a Manager to decide ${number}`}
      description="Check the request first. A Manager picks the outcome: reject or refund."
      confirm="Send request" busy="Sending…"
      disabled={supports === null || !note.trim() || cause === null}
      run={async () => {
        const result = await requestReturnDecision(id, { photoSupportsReason: supports as boolean, note, batchCodeMatches: batchMatches, expiryMatches, cause: cause! });
        return result.ok ? { ok: true as const } : result;
      }}
      successMessage="Sent to a Manager. The Return shows Waiting for approval until they decide."
    >
      <div className="space-y-2">
        <p className="text-[13px] font-medium text-foreground">Check the request</p>
        <p className={`flex items-center gap-2 text-sm ${inWindow ? "text-[#166534]" : "text-[#b91c1c]"}`}>
          {inWindow ? <Check aria-hidden className="size-4" /> : <X aria-hidden className="size-4" />}
          {inWindow ? "Requested within the Refund window" : "Requested after the Refund window closed"}
        </p>
      </div>
      <fieldset className="space-y-2">
        <legend className={`text-[13px] font-medium text-foreground ${requiredMark}`}>Does the photo support the reason ({reason})?</legend>
        {([[true, "Yes, the photo shows it"], [false, "No, or it is unclear"]] as const).map(([value, label]) => (
          <label key={label} className="flex items-center gap-2 text-[#1f1a2e]">
            <input type="radio" name={`photo-supports-${id}`} checked={supports === value} onChange={() => setSupports(value)} />{label}
          </label>
        ))}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium text-foreground">QA check of the photos and video</legend>
        <label className="flex items-center gap-2 text-[#1f1a2e]">
          <input type="checkbox" checked={batchMatches} onChange={(e) => setBatchMatches(e.target.checked)} />
          Lot code visible and matches{label?.batchCode ? ` (${label.batchCode})` : ""}
        </label>
        <label className="flex items-center gap-2 text-[#1f1a2e]">
          <input type="checkbox" checked={expiryMatches} onChange={(e) => setExpiryMatches(e.target.checked)} />
          Expiry date visible and matches{label?.expiryDate ? ` (${label.expiryDate})` : ""}
        </label>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className={`text-[13px] font-medium text-foreground ${requiredMark}`}>What caused it?</legend>
        {([["product-fault", "Product fault: damaged, defective or spoiled (covered)"], ["courier-damage", "Courier damage after a proper handover (not covered)"]] as const).map(([value, text]) => (
          <label key={value} className="flex items-center gap-2 text-[#1f1a2e]">
            <input type="radio" name={`cause-${id}`} checked={cause === value} onChange={() => setCause(value)} />{text}
          </label>
        ))}
      </fieldset>
      <div className="space-y-1.5">
        <Label required htmlFor={`decide-note-${id}`} className="text-[13px] font-medium text-foreground">Note for the Manager</Label>
        <Textarea maxLength={1000} id={`decide-note-${id}`} aria-required value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you checked and what you suggest" />
        <CharCount value={note} max={1000} />
      </div>
    </OrderActionDialog>
  );
}

/**
 * Staff send a Return the Lot check rejected to a Manager with a note (2026-12-08), e.g. when the label shows a code IMS
 * should know. It waits in Approvals; the Manager reopens it or keeps it rejected. Never optimistic: a Manager decides.
 */
export function RequestLotCheckReview({ id, number }: { id: number; number: string }) {
  const [note, setNote] = useState("");
  return (
    <OrderActionDialog
      trigger="Request Manager review…"
      title={`Ask a Manager to review ${number}`}
      description="The Lot check rejected this request automatically. A Manager can reopen it for review, or keep it rejected."
      confirm="Send request" busy="Sending…"
      disabled={!note.trim()}
      run={async () => {
        const result = await requestLotCheckReview(id, note);
        return result.ok ? { ok: true as const } : result;
      }}
      successMessage="Sent to a Manager. The Return shows Waiting for approval until they decide."
    >
      <div className="space-y-1.5">
        <Label required htmlFor={`review-note-${id}`} className="text-[13px] font-medium text-foreground">Note for the Manager</Label>
        <Textarea id={`review-note-${id}`} aria-required value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)}
          placeholder="Why it should be looked at again, e.g. the photo shows lot code 24A-118" />
        <CharCount value={note} max={1000} />
      </div>
    </OrderActionDialog>
  );
}
