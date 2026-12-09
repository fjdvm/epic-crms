import { Loader2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import { suggestTicketAssignee } from "./reassign-actions";
import { ASSIGN_SUGGEST_REFUSALS, type AssigneeSuggestion } from "./assign-suggest-view";

type Asked = { suggestion: AssigneeSuggestion } | { refusal: string };

/**
 * One ask per Ticket and assignee for this page visit: reopening the drawer, Cancel on the confirm or React's
 * double effect reuse it instead of asking the model again (each ask stores a suggestion row).
 */
const asked = new Map<string, Promise<Asked>>();

/** Tests only: forget earlier asks. */
export function resetAssignSuggestions() {
  asked.clear();
}

function askOnce(key: string, ticketId: number, retry: boolean): Promise<Asked> {
  const earlier = asked.get(key);
  if (earlier && !retry) return earlier;
  const pending = Promise.resolve()
    .then(() => suggestTicketAssignee(ticketId, crypto.randomUUID()))
    .then((outcome): Asked => (outcome.ok ? { suggestion: outcome.suggestion } : { refusal: ASSIGN_SUGGEST_REFUSALS[outcome.reason] }))
    .catch((): Asked => ({ refusal: ASSIGN_SUGGEST_REFUSALS.unavailable }));
  asked.set(key, pending);
  // A refusal is not kept, so the next open asks again.
  void pending.then((a) => { if ("refusal" in a && asked.get(key) === pending) asked.delete(key); });
  return pending;
}

/**
 * When a Manager opens a Ticket, CREOMS asks at once who should handle it and answers with a name, why they suit it,
 * and the facts it counted. Asking changes nothing. Assign hands the pick to the drawer's own confirm, so the Manager
 * still decides.
 */
export function AssignSuggestion({
  ticketId,
  assigneeId,
  disabled,
  onAssign,
}: {
  ticketId: number;
  /** Who holds the Ticket now; a new holder means a new ask. */
  assigneeId: string | null;
  disabled?: boolean;
  onAssign: (suggestion: AssigneeSuggestion) => void;
}) {
  const key = `${ticketId}:${assigneeId ?? "none"}`;
  const [suggestion, setSuggestion] = useState<AssigneeSuggestion | null>(null);
  const [pending, setPending] = useState(true);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const ask = (retry: boolean) => {
    let live = true;
    setPending(true);
    setRefusal(null);
    void askOnce(key, ticketId, retry).then((a) => {
      if (!live) return;
      if ("suggestion" in a) setSuggestion(a.suggestion);
      else setRefusal(a.refusal);
      setPending(false);
    });
    return () => { live = false; };
  };

  useEffect(() => ask(false), [key]);

  if (dismissed) return null;

  if (!suggestion) {
    if (pending) {
      return (
        <p role="status" className="inline-flex items-center gap-1.5 text-sm text-[#5b2a86]">
          <Loader2 aria-hidden className="size-3.5 animate-spin" />
          Finding the best person…
        </p>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-2">
        {refusal && <p role="alert" className="text-sm text-[#9a3412]">{refusal}</p>}
        <button
          type="button"
          onClick={() => ask(true)}
          disabled={disabled}
          className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-[#e6e1ee] bg-[#f6f1fb] px-3 py-1.5 text-sm font-medium text-[#5b2a86] disabled:opacity-60"
        >
          <Sparkles aria-hidden className="size-3.5" />
          Try again
        </button>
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
        <button type="button" onClick={() => setDismissed(true)} className="rounded-lg border border-[#e6e1ee] bg-white px-3 py-1.5 font-medium text-[#1f1a2e]">
          Dismiss
        </button>
      </div>
      <p className="text-[11px] text-[#8a8299]">Nothing changes until you assign. Your name is logged with the decision.</p>
    </section>
  );
}
