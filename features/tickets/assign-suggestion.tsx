import { Loader2, Sparkles } from "lucide-react";
import { useState } from "react";

import { suggestTicketAssignee } from "./reassign-actions";
import { ASSIGN_SUGGEST_REFUSALS, type AssigneeSuggestion } from "./assign-suggest-view";

/**
 * A Manager asks who should handle this Ticket; CREOMS answers with a name, why they suit it, and the facts it counted.
 * Asking changes nothing. Assign hands the pick to the drawer's own confirm, so the Manager still decides.
 */
export function AssignSuggestion({
  ticketId,
  disabled,
  onAssign,
}: {
  ticketId: number;
  disabled?: boolean;
  onAssign: (suggestion: AssigneeSuggestion) => void;
}) {
  const [suggestion, setSuggestion] = useState<AssigneeSuggestion | null>(null);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const ask = async () => {
    setPending(true);
    setRefusal(null);
    try {
      const outcome = await suggestTicketAssignee(ticketId, crypto.randomUUID());
      if (outcome.ok) setSuggestion(outcome.suggestion);
      else setRefusal(ASSIGN_SUGGEST_REFUSALS[outcome.reason]);
    } catch {
      setRefusal(ASSIGN_SUGGEST_REFUSALS.unavailable);
    } finally {
      setPending(false);
    }
  };

  if (!suggestion) {
    return (
      <div className="flex flex-col gap-1">
        <button
          type="button"
          onClick={ask}
          disabled={pending || disabled}
          className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-[#e6e1ee] bg-[#f6f1fb] px-3 py-1.5 text-sm font-medium text-[#5b2a86] disabled:opacity-60"
        >
          {pending ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Sparkles aria-hidden className="size-3.5" />}
          {pending ? "Finding the best person…" : "Suggest assignee"}
        </button>
        {refusal && <p role="alert" className="text-sm text-[#9a3412]">{refusal}</p>}
      </div>
    );
  }

  const first = suggestion.suggestedName.split(/\s+/)[0] || suggestion.suggestedName;

  return (
    <section aria-label="Suggested assignee" className="flex flex-col gap-2 rounded-lg border border-[#e6dcf2] bg-[#faf7fd] p-3 text-sm">
      <p className="flex items-center gap-1.5 text-xs font-medium text-[#5b2a86]">
        <Sparkles aria-hidden className="size-3.5" />
        {suggestion.byRule ? "Suggested by rule" : "AI suggestion"}
      </p>
      <p className="text-[#1f1a2e]">
        <span className="font-semibold">{suggestion.suggestedName}</span>
        <span className="text-[#6e6680]"> · {suggestion.suggestedRole === "manager" ? "Manager" : "Staff"} · {suggestion.suggestedOpen} open</span>
      </p>
      <div>
        <p className="text-xs font-medium text-[#6e6680]">Why {first} suits this Ticket</p>
        <p className="mt-0.5 text-[#1f1a2e]">{suggestion.why}</p>
      </div>
      {suggestion.facts.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-4 text-xs text-[#6e6680]">
          {suggestion.facts.map((f) => <li key={f}>{f}</li>)}
        </ul>
      )}
      <div className="flex gap-2 pt-1">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onAssign(suggestion)}
          className="rounded-lg bg-[#5b2a86] px-3 py-1.5 font-medium text-white disabled:opacity-50"
        >
          Assign {first}
        </button>
        <button type="button" onClick={() => setSuggestion(null)} className="rounded-lg border border-[#e6e1ee] bg-white px-3 py-1.5 font-medium text-[#1f1a2e]">
          Dismiss
        </button>
      </div>
      <p className="text-[11px] text-[#8a8299]">Nothing changes until you assign. Your name is logged with the decision.</p>
    </section>
  );
}
