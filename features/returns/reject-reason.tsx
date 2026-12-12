"use client";

import { CharCount } from "@/components/ui/char-count";
import { FieldError, invalidProps } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { requiredMark } from "@/lib/required";
import { reason as reasonField } from "@/lib/validation/fields";

/** The same check the server makes on a decline reason, so Other's words are refused here first. */
export const REJECT_REASON_MAX = 1000;
const OTHER_WORDS = reasonField({ label: "reason", max: REJECT_REASON_MAX, multiline: true, emptyMessage: "Enter a reason for declining the Return." });

/** What is wrong with Other's words, or null; nothing is said while the box is still empty. */
export function rejectReasonProblem({ choice, other }: RejectChoice): string | null {
  if (choice !== OTHER_REASON || !other.trim()) return null;
  const checked = OTHER_WORDS.safeParse(other);
  return checked.success ? null : (checked.error.issues[0]?.message ?? null);
}

/**
 * Why a Refund request is rejected (owner's decision, 2026-12-06): a Manager picks one, or Other and says why in words.
 * The chosen text is the reason the Customer sees.
 */
export const REJECT_REASONS = [
  "The photos or video do not show the problem",
  "The batch code or expiry date does not match our records",
  "The damage was caused by the courier after handover, which our policy does not cover",
  "It was requested after the 24-hour window",
  "It is not covered by our policy (for example, a change of mind on perishable goods)",
] as const;
export const OTHER_REASON = "Other";

export type RejectChoice = { choice: string; other: string };
export const NO_REJECT_CHOICE: RejectChoice = { choice: "", other: "" };

/** The reason to send, or "" while incomplete: a listed reason as it reads, or Other's own words. */
export function rejectReasonText({ choice, other }: RejectChoice): string {
  if (choice === OTHER_REASON) return rejectReasonProblem({ choice, other }) ? "" : other.trim();
  return (REJECT_REASONS as readonly string[]).includes(choice) ? choice : "";
}

export function RejectReason({ id, value, onChange }: { id: string; value: RejectChoice; onChange: (next: RejectChoice) => void }) {
  const problem = rejectReasonProblem(value);
  return (
    <fieldset className="space-y-2">
      <legend className={`text-[13px] font-medium text-foreground ${requiredMark}`}>Reason, shown to the Customer</legend>
      {[...REJECT_REASONS, OTHER_REASON].map((reason) => (
        <label key={reason} className="flex items-start gap-2 text-sm text-[#1f1a2e]">
          <input type="radio" className="mt-1" name={`reject-reason-${id}`} checked={value.choice === reason}
            onChange={() => onChange({ ...value, choice: reason })} />
          {reason}
        </label>
      ))}
      {value.choice === OTHER_REASON && (
        <div className="space-y-1.5 pl-6">
          <Label required htmlFor={`reject-other-${id}`} className="text-[13px] font-medium text-foreground">What is the reason?</Label>
          <Textarea maxLength={REJECT_REASON_MAX} id={`reject-other-${id}`} aria-required autoFocus value={value.other}
            onChange={(e) => onChange({ ...value, other: e.target.value })} placeholder="Why this Refund request is rejected"
            {...invalidProps(`reject-other-${id}-error`, problem)} />
          <CharCount value={value.other} max={REJECT_REASON_MAX} />
          <FieldError id={`reject-other-${id}-error`} message={problem} />
        </div>
      )}
    </fieldset>
  );
}
