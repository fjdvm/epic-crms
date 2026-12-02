"use client";

import { useState } from "react";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { OrderActionDialog } from "@/features/orders/action-dialog";
import { requiredMark } from "@/lib/required";

import { Check, X } from "lucide-react";

import { approveReturn, declineReturn, markReturnReplaced, requestReturnDecision } from "./actions";
import { refundReturnThroughXendit } from "./xendit-refund-actions";
import type { ReturnResolution } from "./returns";

type Step = "approve" | "decline" | "refund" | "replace";
const LABELS: Record<Step, [string, string]> = {
  approve: ["Approve the return", "The Customer is told it is approved."],
  decline: ["Reject the return", "Customer is told why"],
  refund: ["Refund", "Sent back through Xendit to how the Customer paid."],
  replace: ["Send a replacement", "A ₱0 Replacement Order, packed and dispatched like any Order."],
};

/** Figma "Dialog · Request manager approval": what Staff suggest and why. Never optimistic: a Manager decides. */
export function RequestApproval({ id, number, steps, preferred }: { id: number; number: string; steps: Step[]; preferred: ReturnResolution }) {
  const [step, setStep] = useState<Step>(steps[0]);
  const [goodsRequired, setGoodsRequired] = useState<boolean | null>(null);
  const [note, setNote] = useState("");
  const needsGoods = step === "approve";

  function run() {
    const options = { reason: note };
    if (step === "approve") return approveReturn(id, goodsRequired as boolean, preferred, options);
    if (step === "decline") return declineReturn(id, note, options);
    if (step === "refund") return refundReturnThroughXendit(id, undefined, options);
    return markReturnReplaced(id, options);
  }

  return (
    <OrderActionDialog
      trigger="Request approval…"
      title="Ask a Manager to approve"
      description={`${number}. Replacements, refunds and rejections need a Manager. You can suggest one.`}
      confirm="Send request" busy="Sending…"
      disabled={!note.trim() || (needsGoods && goodsRequired === null)}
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
      {needsGoods && (
        <fieldset className="space-y-2">
          <legend className={`text-[13px] font-medium text-foreground ${requiredMark}`}>Must the goods come back?</legend>
          {([[true, "Yes"], [false, "No"]] as const).map(([value, label]) => (
            <label key={label} className="flex items-center gap-2"><input type="radio" name={`req-goods-${id}`} checked={goodsRequired === value} onChange={() => setGoodsRequired(value)} />{label}</label>
          ))}
        </fieldset>
      )}
      <div className="space-y-1.5">
        <Label required htmlFor={`request-note-${id}`} className="text-[13px] font-medium text-foreground">Note for the Manager</Label>
        <Textarea id={`request-note-${id}`} aria-required value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why you suggest this" />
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
      description="Check the request first. A Manager picks the outcome: reject, refund or replacement."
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
          Batch code visible and matches{label?.batchCode ? ` (${label.batchCode})` : ""}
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
        <Textarea id={`decide-note-${id}`} aria-required value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you checked and what you suggest" />
      </div>
    </OrderActionDialog>
  );
}
