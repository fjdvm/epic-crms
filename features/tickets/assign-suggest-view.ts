/** What the browser sees of an assignee suggestion; a plain module so server and client can both import it. */

export type AssignSuggestFailure = "not-found" | "completed" | "no-candidates" | "forbidden" | "unavailable";

export interface AssigneeSuggestion {
  id: number;
  ticketId: number;
  model: string;
  /** True when no model answered and the fixed rule picked. */
  byRule: boolean;
  suggestedId: string;
  suggestedName: string;
  suggestedRole: "staff" | "manager";
  suggestedOpen: number;
  /** Why this person suits the Ticket, in plain words. */
  why: string;
  /** The facts CREOMS counted for them. */
  facts: string[];
  decision: { kind: "accepted" | "changed"; appliedName: string; by: string } | null;
  createdAt: string;
}

export const ASSIGN_SUGGEST_REFUSALS: Record<AssignSuggestFailure, string> = {
  "not-found": "This Ticket no longer exists.",
  completed: "The Customer has completed this Ticket, so it can no longer change.",
  "no-candidates": "No one else can take this Ticket right now.",
  forbidden: "Only a CREOMS Manager can assign Tickets.",
  unavailable: "CREOMS could not suggest anyone right now. Choose someone yourself, or try again.",
};

/** The reason both people are told when a Manager assigns the suggested person. */
export function suggestedReason(suggestion: Pick<AssigneeSuggestion, "byRule" | "why">): string {
  return `${suggestion.byRule ? "Suggested by rule" : "AI-suggested"}: ${suggestion.why}`.slice(0, 500);
}
