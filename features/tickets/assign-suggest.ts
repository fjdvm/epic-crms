import { z } from "zod";
import type postgres from "postgres";
import type { AiGate } from "@/lib/rate-limit/ai-gate";

import type { Completer } from "@/features/feedback/sentiment-clients";

import { ticketText } from "./ai-text";
import type { AssigneeSuggestion, AssignSuggestFailure } from "./assign-suggest-view";

export type { AssigneeSuggestion, AssignSuggestFailure };

/** Someone the Ticket could go to, as `loadAssignableStaff` gives them: never Admin, CEO or VP. */
export interface AssignCandidate {
  id: string;
  name: string;
  role: "staff" | "manager";
  open: number;
}

export interface AssignSuggestDeps {
  /** The ecommerce database; read only. */
  tickets: postgres.Sql;
  /** CREOMS's own `crms` schema; records the suggestion and the Manager's decision. */
  crms: postgres.Sql;
  aiGate?: AiGate;
}

/** The model that answered, when no model could: the fixed rule picked. */
export const RULE_MODEL = "rule";

const WHY_MAX = 240;

const PROMPT =
  "You help a Manager of a small food store choose who should handle a customer support ticket. You see the ticket text and a list of " +
  "team members by letter, with their role, how many tickets they hold now, how many tickets of this category they closed before, and how many " +
  "earlier tickets from this same customer they handled. Prefer someone with a light load; prefer category and customer experience; give Urgent " +
  "or very upset customers to a Manager when one is free. Choose exactly one letter from the list. In `why`, say in plain English, under 200 " +
  "characters, why that person suits this ticket, using only the facts given (call them 'they', never a letter or a name). " +
  'Reply with JSON only: {"candidate": "<letter>", "why": "<under 200 characters>"}.';

const answerSchema = z.object({
  candidate: z.string().trim().toUpperCase(),
  why: z.string().trim().min(1).transform((v) => v.replace(/\s+/g, " ").slice(0, WHY_MAX)),
});

type Row = Record<string, unknown>;

interface Experience {
  categoryClosed: number;
  customerHandled: number;
}

interface Scored extends AssignCandidate, Experience {
  label: string;
}

function toSuggestion(r: Row): AssigneeSuggestion {
  return {
    id: Number(r.id),
    ticketId: Number(r.ticket_id),
    model: r.model as string,
    byRule: r.model === RULE_MODEL,
    suggestedId: r.suggested_id as string,
    suggestedName: r.suggested_name as string,
    suggestedRole: r.suggested_role as "staff" | "manager",
    suggestedOpen: Number(r.suggested_open),
    why: r.why as string,
    facts: Array.isArray(r.facts) ? (r.facts as string[]) : JSON.parse(String(r.facts ?? "[]")),
    decision: r.decision ? { kind: r.decision as "accepted" | "changed", appliedName: r.applied_name as string, by: r.decided_by_name as string } : null,
    createdAt: new Date(r.created_at as Date).toISOString(),
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The facts our code counted for one person, so the description never rests on the model's word alone. */
export function factsFor(person: Scored, everyone: Scored[], ticket: { category: string; priority: string }): string[] {
  const average = everyone.reduce((sum, p) => sum + p.open, 0) / Math.max(1, everyone.length);
  const lightest = everyone.every((p) => p.open >= person.open);
  const facts = [`${plural(person.open, "open Ticket")} now (team average ${Math.round(average * 10) / 10})${lightest ? ", the lightest load" : ""}`];
  if (person.categoryClosed > 0) facts.push(`Closed ${plural(person.categoryClosed, `${ticket.category} Ticket`)} before`);
  if (person.customerHandled > 0) facts.push(`Handled ${plural(person.customerHandled, "earlier Ticket")} from this Customer`);
  if (person.role === "manager" && ticket.priority === "urgent") facts.push("A Manager, for an Urgent Ticket");

  return facts;
}

/** The fixed rule when no model answers: the lightest load, then category experience, then this Customer, then name. */
export function pickByRule(people: Scored[]): Scored {
  return [...people].sort(
    (a, b) => a.open - b.open || b.categoryClosed - a.categoryClosed || b.customerHandled - a.customerHandled || a.name.localeCompare(b.name),
  )[0];
}

function ruleWhy(person: Scored, everyone: Scored[], category: string): string {
  const lightest = everyone.every((p) => p.open >= person.open);
  const parts = [lightest ? "They have the lightest load on the team" : "They have a light load"];
  if (person.categoryClosed > 0) parts.push(`have closed ${category} Tickets before`);
  if (person.customerHandled > 0) parts.push("have helped this Customer before");

  return `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]}.`;
}

/** The newest suggestion for a Ticket, or null. */
export async function latestAssigneeSuggestion(crms: postgres.Sql, ticketId: number): Promise<AssigneeSuggestion | null> {
  const [row] = await crms<Row[]>`select * from crms.ticket_assign_suggestions where ticket_id = ${ticketId} order by created_at desc, id desc limit 1`;

  return row ? toSuggestion(row) : null;
}

/**
 * Suggests who should handle a Ticket, on a Manager's request. The model sees the Ticket text and the candidates by
 * letter only (role and counts, never names). If no model answers, a fixed rule picks. Nothing on the Ticket changes:
 * only the Manager's own Assign does that.
 */
export async function suggestAssignee(
  deps: AssignSuggestDeps,
  actor: { id: string; name: string },
  ticketId: number,
  candidates: AssignCandidate[],
  models: { model: string; complete: Completer }[],
  operationId: string,
): Promise<{ ok: true; suggestion: AssigneeSuggestion } | { ok: false; reason: AssignSuggestFailure }> {
  const [ticket] = await deps.tickets<Row[]>`
    select t.subject, t.status, t.category, t.priority, t.customer_id, t.claimed_by_id, c.full_name
    from tickets t left join customers c on c.id = t.customer_id where t.id = ${ticketId}`;
  if (!ticket) return { ok: false, reason: "not-found" };
  if (ticket.status === "completed") return { ok: false, reason: "completed" };

  const [replay] = await deps.crms<Row[]>`
    select * from crms.ticket_assign_suggestions where requested_by_id = ${actor.id} and operation_id = ${operationId}`;
  if (replay) return { ok: true, suggestion: toSuggestion(replay) };

  const pool = candidates.filter((c) => c.id !== ticket.claimed_by_id);
  if (!pool.length) return { ok: false, reason: "no-candidates" };

  const category = String(ticket.category ?? "Other");
  const priority = String(ticket.priority ?? "normal");
  const ids = pool.map((c) => c.id);
  const counts = await deps.tickets<{ claimed_by_id: string; category_closed: number; customer_handled: number }[]>`
    select claimed_by_id,
      count(*) filter (where category = ${category} and status in ('resolved', 'completed'))::int as category_closed,
      count(*) filter (where customer_id = ${ticket.customer_id as string} and id <> ${ticketId})::int as customer_handled
    from tickets where claimed_by_id = any(${ids}::text[]) group by claimed_by_id`;
  const byId = new Map(counts.map((r) => [r.claimed_by_id, r]));
  const people: Scored[] = pool.map((c, i) => ({
    ...c,
    label: String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : ""),
    categoryClosed: byId.get(c.id)?.category_closed ?? 0,
    customerHandled: byId.get(c.id)?.customer_handled ?? 0,
  }));

  let chosen: Scored | null = null;
  let why = "";
  let model = RULE_MODEL;
  let sent = "";

  if (models.length && (!deps.aiGate || (await deps.aiGate()).allowed)) {
    const messages = await deps.tickets<Row[]>`
      select sender, body from ticket_messages where ticket_id = ${ticketId} and internal is not true order by created_at, id`;
    const names = [String(ticket.full_name ?? ""), ...pool.map((p) => p.name)];
    const text = ticketText(
      ticket.subject as string,
      messages.map((m) => ({ sender: m.sender as "customer" | "staff" | "assistant", body: (m.body as string) ?? "" })),
      names,
    );
    const list = people
      .map((p) => `${p.label}: ${p.role === "manager" ? "Manager" : "Staff"}; holds ${p.open} open; closed ${p.categoryClosed} ${category} before; handled ${p.customerHandled} earlier from this customer`)
      .join("\n");
    sent = `Category: ${category}\nPriority: ${priority}\n${text}\n\nTeam:\n${list}`;

    for (const m of models) {
      try {
        const answer = answerSchema.parse(await m.complete(PROMPT, sent, answerSchema));
        const pick = people.find((p) => p.label === answer.candidate);
        if (!pick) throw new Error(`Unknown candidate ${answer.candidate}`);
        chosen = pick;
        why = answer.why;
        model = m.model;
        break;
      } catch (error) {
        console.error(`The model ${m.model} could not suggest an assignee for TKT-${ticketId}`, error);
      }
    }
  }

  if (!chosen) {
    chosen = pickByRule(people);
    why = ruleWhy(chosen, people, category);
    model = RULE_MODEL;
    sent = "";
  }

  const facts = factsFor(chosen, people, { category, priority });
  const [row] = await deps.crms<Row[]>`
    insert into crms.ticket_assign_suggestions
      (ticket_id, requested_by_id, requested_by_name, operation_id, model, sent_text, suggested_id, suggested_name, suggested_role, suggested_open, why, facts)
    values (${ticketId}, ${actor.id}, ${actor.name}, ${operationId}, ${model}, ${sent}, ${chosen.id}, ${chosen.name}, ${chosen.role}, ${chosen.open},
      ${why}, ${deps.crms.json(facts)})
    on conflict (requested_by_id, operation_id) do update set requested_by_name = excluded.requested_by_name
    returning *`;

  return { ok: true, suggestion: toSuggestion(row) };
}

/**
 * Records what the Manager did with a suggestion once the Ticket is assigned: `accepted` when it went to the suggested
 * person, `changed` when to someone else. Returns the suggestion as it was, or null when it is not this Ticket's.
 */
export async function recordAssigneeDecision(
  crms: postgres.Sql,
  suggestionId: number,
  ticketId: number,
  applied: { id: string; name: string },
  deciderName: string,
): Promise<{ kind: "accepted" | "changed"; suggestion: AssigneeSuggestion } | null> {
  const [row] = await crms<Row[]>`select * from crms.ticket_assign_suggestions where id = ${suggestionId} and ticket_id = ${ticketId}`;
  if (!row) return null;
  const suggestion = toSuggestion(row);
  const kind = suggestion.suggestedId === applied.id ? "accepted" : "changed";
  await crms`
    update crms.ticket_assign_suggestions
    set decision = ${kind}, applied_id = ${applied.id}, applied_name = ${applied.name}, decided_by_name = ${deciderName}, decided_at = now()
    where id = ${suggestionId} and decision is null`;

  return { kind, suggestion };
}
