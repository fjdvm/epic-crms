"use client";

import { Sparkles } from "lucide-react";

import { useOptimisticAction } from "@/hooks/use-optimistic-action";
import { cn } from "@/lib/utils";

import { switchAutoReply, type AutoReplyOutcome } from "./actions";
import type { AutoReplyState } from "./auto-reply-store";

const REFUSALS: Record<Exclude<AutoReplyOutcome, { ok: true }>["reason"], string> = {
  "read-only": "Your Role can only view shop work, so Auto reply stays as it was.",
  "not-found": "This Ticket no longer exists, so Auto reply was not changed.",
  unavailable: "CREOMS could not change Auto reply just now. It is back as it was; try again.",
};

/**
 * The Auto switch (#881): on, the AI assistant answers this Customer's new Messages by itself, with the Order
 * assistant's limits, even while the team is working. Staff and Managers switch it; it flips at once and rolls back
 * with the reason if the server refuses.
 */
export function AutoReplyToggle({ ticketId, initial }: { ticketId: number; initial: AutoReplyState }) {
  const { state, pending, run } = useOptimisticAction<boolean>(initial.enabled);
  const on = state;

  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={pending}
      title={
        on
          ? `The AI assistant answers this Customer by itself${initial.enabled && initial.changedByName ? ` (switched on by ${initial.changedByName})` : ""}. Click to turn it off.`
          : "Let the AI assistant answer this Customer by itself. It only reads their own Orders and never promises refunds, discounts or replacements."
      }
      onClick={() => run(!on, () => switchAutoReply(ticketId, !on), { refusal: (o) => REFUSALS[o.reason] })}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg border px-[14px] py-[9px] text-sm font-medium leading-[normal] whitespace-nowrap disabled:opacity-50",
        on ? "border-[#5b2a86] bg-[#5b2a86] text-white" : "border-[#e6e1ee] bg-white text-[#1f1a2e]",
      )}
    >
      <Sparkles aria-hidden className="size-3.5" />
      Auto
    </button>
  );
}
