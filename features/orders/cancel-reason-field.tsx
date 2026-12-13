import { Loader2, Sparkles } from "lucide-react";
import { useRef, useState } from "react";

import { useTrackedTransition } from "@/hooks/use-loading-bar";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { requiredMark } from "@/lib/required";
import { cn } from "@/lib/utils";

import { draftCancelReason } from "./cancel-reason-ai";
import { DRAFT_UNAVAILABLE, type CancelReasonKind } from "./cancel-reason-kinds";
import {
  CANCEL_REASONS, cancelReasonReady, composeCancelReason, isCancelReasonCode, noteLimit, noteRequired, type CancelReasonCode,
} from "./cancel-reasons";

/**
 * The reason being given: one from the list, a note, and whether the note came from the ✨ draft (kept when edited, so
 * the audit says so). `text` is what is sent and stored, "Label" or "Label: note"; empty until a reason is picked.
 */
export interface CancelReason { code: CancelReasonCode | null; note: string; text: string; aiDrafted: boolean }
export const EMPTY_REASON: CancelReason = { code: null, note: "", text: "", aiDrafted: false };

/** The reason after a change to its pick or note, with `text` kept in step. */
export function cancelReason(code: CancelReasonCode | null, note: string, aiDrafted: boolean): CancelReason {
  return { code, note, text: code ? composeCancelReason(code, note) : "", aiDrafted };
}

/** State for one cancel modal's reason field. */
export function useCancelReason() {
  const [reason, setReason] = useState<CancelReason>(EMPTY_REASON);
  return { reason, setReason, filled: cancelReasonReady(reason.code, reason.note) };
}

/**
 * Why the Order is cancelled (owner's request, 2026-12-13): a reason from the list, and a note that Other needs. The
 * storefront shows both to the Customer on My orders and in the email. The ✨ button asks AI to write the note, using what
 * is already typed; the person reads, edits and submits it.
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
  const limit = value.code ? noteLimit(value.code) : noteLimit("other");
  const needsNote = noteRequired(value.code);
  const over = value.note.trim().length > limit;

  const draft = () => {
    setProblem(null);
    const typed = value.note;
    startDrafting(async () => {
      const result = await draftCancelReason(orderId, kind, typed).catch(() => ({ ok: false as const, reason: DRAFT_UNAVAILABLE }));
      if (!result.ok) { setProblem(result.reason); return; }
      setBefore(typed);
      onChange(cancelReason(value.code, result.reason, true));
      field.current?.focus();
    });
  };

  const undo = () => {
    onChange(cancelReason(value.code, before ?? "", false));
    setBefore(null);
    field.current?.focus();
  };

  return (
    <div className="space-y-3">
      <fieldset className="space-y-2">
        <legend id={`${id}-pick`} className={cn("text-[13px] font-medium text-foreground", requiredMark)}>Reason</legend>
        <ToggleGroup type="single" variant="chip" aria-labelledby={`${id}-pick`} aria-required value={value.code ?? ""}
          onValueChange={(next) => isCancelReasonCode(next) && onChange(cancelReason(next, value.note, value.aiDrafted))}
          className="flex-wrap justify-start gap-2">
          {CANCEL_REASONS.map((reason) => (
            <ToggleGroupItem key={reason.code} value={reason.code} className="text-[13px]">{reason.label}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </fieldset>
      <div className="space-y-1.5">
        <Label required={needsNote} htmlFor={id} className="text-[13px] font-medium text-foreground">
          {needsNote ? "Note" : "Note (optional)"}
        </Label>
        <div className="relative">
          <Textarea
            ref={field}
            id={id}
            aria-required={needsNote}
            aria-invalid={over || undefined}
            aria-describedby={`${id}-hint`}
            aria-busy={drafting}
            value={value.note}
            maxLength={limit}
            rows={3}
            placeholder={placeholder ?? "A few words for the Customer, or for ✨ to write it"}
            readOnly={drafting}
            onChange={(event) => {
              const note = event.target.value;
              // Clearing the note drops the draft: what is typed next is the person's own.
              onChange(cancelReason(value.code, note, value.aiDrafted && note.trim().length > 0));
              if (!note.trim()) setBefore(null);
            }}
            className="resize-none pr-10"
          />
          <button
            type="button"
            onClick={draft}
            disabled={drafting}
            aria-label="Write a note with AI"
            title="Write a note with AI"
            className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-md bg-[#efe6f8] text-[#5b2a86] hover:bg-[#e7dcf6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8b5cf6] disabled:opacity-60"
          >
            {drafting ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Sparkles aria-hidden className="size-4" />}
          </button>
        </div>
        <div className="flex items-start justify-between gap-3">
          <p id={`${id}-hint`} className="text-xs text-[#71717a]">
            {drafting ? "Writing a note…" : value.aiDrafted ? "AI draft. Check it before you send: the Customer sees this note." : "The Customer sees the reason and note on My orders and in the cancellation email."}
          </p>
          <span className={cn("shrink-0 text-xs tabular-nums", over ? "text-[#b91c1c]" : "text-[#a1a1aa]")}>{value.note.length}/{limit}</span>
        </div>
        {before !== null && value.aiDrafted && !drafting && (
          <button type="button" onClick={undo} className="text-xs font-medium text-[#5b2a86] hover:underline">Undo AI draft</button>
        )}
        {problem && <p role="status" className="text-xs text-[#b45309]">{problem}</p>}
      </div>
    </div>
  );
}
