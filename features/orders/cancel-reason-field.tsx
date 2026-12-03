
import { Loader2, Sparkles } from "lucide-react";
import { useRef, useState } from "react";

import { useTrackedTransition } from "@/hooks/use-loading-bar";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { draftCancelReason } from "./cancel-reason-ai";
import { DRAFT_UNAVAILABLE, REASON_LIMIT, type CancelReasonKind } from "./cancel-reason-kinds";

/** The reason being typed, and whether its text came from the ✨ draft (kept when edited, so the audit says so). */
export interface CancelReason { text: string; aiDrafted: boolean }
export const EMPTY_REASON: CancelReason = { text: "", aiDrafted: false };

/** State for one cancel modal's reason field. */
export function useCancelReason() {
  const [reason, setReason] = useState<CancelReason>(EMPTY_REASON);
  return { reason, setReason, filled: reason.text.trim().length > 0 };
}

/**
 * Why the Order is cancelled. Required: the storefront shows it to the Customer on My orders and in the email.
 * The ✨ button asks AI to write it, using what is already typed as a note; the person reads, edits and submits it.
 */
export function CancelReasonField({ id, orderId, kind, value, onChange, placeholder }: {
  id: string;
  orderId: number;
  kind: CancelReasonKind;
  value: CancelReason;
  onChange: (value: CancelReason) => void;
  placeholder?: string;
}) {
  const [drafting, startDrafting] = useTrackedTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  const draft = () => {
    setProblem(null);
    const typed = value.text;
    startDrafting(async () => {
      const result = await draftCancelReason(orderId, kind, typed).catch(() => ({ ok: false as const, reason: DRAFT_UNAVAILABLE }));
      if (!result.ok) { setProblem(result.reason); return; }
      setBefore(typed);
      onChange({ text: result.reason, aiDrafted: true });
      field.current?.focus();
    });
  };

  const undo = () => {
    onChange({ text: before ?? "", aiDrafted: false });
    setBefore(null);
    field.current?.focus();
  };

  return (
    <div className="space-y-1.5">
      <Label required htmlFor={id} className="text-[13px] font-medium text-foreground">Reason</Label>
      <div className="relative">
        <Textarea
          ref={field}
          id={id}
          aria-required
          aria-describedby={`${id}-hint`}
          aria-busy={drafting}
          value={value.text}
          maxLength={REASON_LIMIT}
          rows={3}
          placeholder={placeholder ?? "Why the Order is cancelled, or a few words for ✨ to write it"}
          readOnly={drafting}
          onChange={(event) => {
            const text = event.target.value;
            // Clearing the field drops the draft: what is typed next is the person's own.
            onChange({ text, aiDrafted: value.aiDrafted && text.trim().length > 0 });
            if (!text.trim()) setBefore(null);
          }}
          className="resize-none pr-10"
        />
        <button
          type="button"
          onClick={draft}
          disabled={drafting}
          aria-label="Write a reason with AI"
          title="Write a reason with AI"
          className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-md bg-[#efe6f8] text-[#5b2a86] hover:bg-[#e7dcf6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8b5cf6] disabled:opacity-60"
        >
          {drafting ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Sparkles aria-hidden className="size-4" />}
        </button>
      </div>
      <div className="flex items-start justify-between gap-3">
        <p id={`${id}-hint`} className="text-xs text-[#71717a]">
          {drafting ? "Writing a reason…" : value.aiDrafted ? "AI draft. Check it before you send: the Customer sees this reason." : "The Customer sees this reason on My orders and in the cancellation email."}
        </p>
        <span className="shrink-0 text-xs tabular-nums text-[#a1a1aa]">{value.text.length}/{REASON_LIMIT}</span>
      </div>
      {before !== null && value.aiDrafted && !drafting && (
        <button type="button" onClick={undo} className="text-xs font-medium text-[#5b2a86] hover:underline">Undo AI draft</button>
      )}
      {problem && <p role="status" className="text-xs text-[#b45309]">{problem}</p>}
    </div>
  );
}
