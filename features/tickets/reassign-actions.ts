"use server";

import { signalStaff } from "@/features/live/staff-signal";
import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { nudgeStaff } from "@/features/notifications/staff-live";
import { portalGateway } from "@/features/notifications/portal-gateway";
import { syncNotificationCopies } from "@/features/notifications/sync";
import { crmsDatabase } from "@/lib/crms-db";
import { gatewayAuditTrail } from "@/lib/gateway";
import { TICKETS_MODULE } from "@/lib/portal/config";
import { isAssignable, shopRole } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { ticketsDatabase, ticketsWriterDatabase } from "@/lib/tickets-db";

import { configuredCompleters } from "@/features/feedback/sentiment-clients";
import { aiGateFor } from "@/lib/rate-limit/ai-gate";

import { auditTicketDenied } from "./tickets-audit";
import { recordAssigneeDecision, suggestAssignee } from "./assign-suggest";
import type { AssigneeSuggestion, AssignSuggestFailure } from "./assign-suggest-view";
import { loadAssignableStaff } from "./staffs";

import {
  claimerWorkload,
  reassignTickets,
  ticketsHeldBy,
  type AbsentTicket,
  type ReassignFailure,
  type ReassignResult,
  type Teammate,
} from "./reassign";

export type ReassignOutcome = ReassignResult | { ok: false; reason: "unavailable" };

export interface TeammateChoice extends Teammate {
  /** Open Tickets they hold now. */
  open: number;
}

export type OptionsOutcome =
  | { ok: true; teammates: TeammateChoice[] }
  | { ok: false; reason: "forbidden" | "unavailable" };

async function manager() {
  const staff = await requireModule(TICKETS_MODULE);

  return shopRole(staff.role) === "manager" ? staff : null;
}

/** Staff the Portal says can work Tickets, by Ticket username, so a Ticket always names a real person. Admin, CEO and VP act as Managers but are never assigned. */
async function directory(): Promise<Teammate[]> {
  const staff = await portalGateway().recipients();

  return staff.flatMap((p) => {
    const role = shopRole(p.role ?? "");
    if (!p.username || !p.name?.trim() || !p.modules.includes(TICKETS_MODULE) || !role || !isAssignable(p.role ?? "")) return [];

    return [{ id: p.username, name: p.name, role }];
  });
}

/** Who a Manager can move Tickets to, with each person's workload. Opened on demand, never on a timer. */
export async function reassignOptions(): Promise<OptionsOutcome> {
  if (!(await manager())) return { ok: false, reason: "forbidden" };

  try {
    const [people, load] = await Promise.all([directory(), claimerWorkload(ticketsDatabase())]);

    return { ok: true, teammates: people.map((p) => ({ ...p, open: load.get(p.id) ?? 0 })) };
  } catch (error) {
    console.error("Reassign choices could not be read", error);

    return { ok: false, reason: "unavailable" };
  }
}

/** The Tickets a bulk move would take from one teammate. */
export async function absentTickets(claimerId: string): Promise<{ ok: true; tickets: AbsentTicket[] } | { ok: false; reason: "forbidden" | "unavailable" }> {
  if (!(await manager())) return { ok: false, reason: "forbidden" };

  try {
    return { ok: true, tickets: await ticketsHeldBy(ticketsDatabase(), String(claimerId)) };
  } catch (error) {
    console.error("The teammate's Tickets could not be read", error);

    return { ok: false, reason: "unavailable" };
  }
}

async function move(
  ticketIds: number[],
  fromId: string,
  toId: string,
  reason: string,
  operationId: string,
  bulk: boolean,
  suggestionId: number | null = null,
): Promise<ReassignOutcome> {
  const caller = await requireModule(TICKETS_MODULE);
  const staff = shopRole(caller.role) === "manager" ? caller : null;
  // A refused or failed move is one `failure` Audit Event (ids only, never the typed reason): the first Ticket is the
  // Target and a bulk move lists every Ticket id. The operation id keeps a replayed move at one event.
  const denied = async (why: string) => auditTicketDenied(caller, { type: "ticket", id: ticketIds[0] ?? null }, "ticket.reassigned",
    bulk ? "move Tickets, starting with" : "move", why, operationId, { ticketIds, fromId: String(fromId), toId: String(toId), bulk });
  if (!staff) {
    await denied("forbidden");
    return { ok: false, reason: "forbidden" };
  }

  try {
    // Reassign goes down: only a Staff member receives a Ticket (owner's decision, 2026-12-13).
    const to = (await directory()).find((p) => p.id === String(toId) && p.role === "staff");
    if (!to) {
      await denied("invalid-recipient");
      return { ok: false, reason: "invalid-recipient" as ReassignFailure };
    }

    let customer: { id: string; name: string } | null = null;
    if (!bulk && ticketIds.length === 1) {
      const [row] = await ticketsDatabase()<{ id: string; full_name: string }[]>`
        select c.id, c.full_name from tickets t join customers c on c.id = t.customer_id where t.id = ${ticketIds[0]}`;
      customer = row ? { id: row.id, name: row.full_name } : null;
    }

    const opId = operationId || randomUUID();
    const result = await reassignTickets(
      { tickets: ticketsWriterDatabase(), crms: crmsDatabase(), audit: gatewayAuditTrail },
      staff,
      { ticketIds, fromId: String(fromId), to, reason, operationId: opId, bulk, customer },
    );

    if (result.ok && suggestionId !== null && result.moved.length === 1) {
      // Best effort: the Ticket is already assigned; the decision on the suggestion is its record and audit.
      await noteSuggestionDecision(staff, result.moved[0], suggestionId, to).catch((error) =>
        console.error("The assignee suggestion's decision could not be saved", error));
    }

    if (result.ok) {
      revalidatePath("/tickets");
      signalStaff("tickets");
      for (const id of result.moved) revalidatePath(`/tickets/${id}`);
      // Best effort: the alerts are already saved; these only make them appear sooner.
      after(async () => {
        await syncNotificationCopies().catch(() => {});
        await nudgeStaff().catch(() => {});
      });
    } else await denied(result.reason);

    return result;
  } catch (error) {
    console.error("Tickets could not be reassigned", error);
    await denied("unavailable");

    return { ok: false, reason: "unavailable" };
  }
}

export async function reassignOne(ticketId: number, fromId: string, toId: string, reason: string, operationId: string) {
  return move([Number(ticketId)], fromId, toId, reason, operationId, false);
}

/**
 * Assign from the Tickets list or drawer: `fromId` is the Claimer the Manager saw, or null for an Unclaimed Ticket. A reason
 * is optional here and defaults to a plain note. `suggestionId` ties the assignment to an assignee suggestion the Manager saw.
 */
export async function assignTicket(
  ticketId: number,
  fromId: string | null,
  toId: string,
  reason: string | undefined,
  operationId: string,
  suggestionId: number | null = null,
) {
  const suggestion = suggestionId === null ? null : Number(suggestionId);
  const valid = suggestion !== null && Number.isSafeInteger(suggestion) && suggestion > 0 ? suggestion : null;

  return move([Number(ticketId)], fromId ?? "", toId, reason?.trim() || "Assigned from the Tickets list.", operationId, false, valid);
}

/**
 * Stores what the Manager did with the suggestion (accepted or changed, under their name). The move itself is audited as
 * `ticket.reassigned`, whose reason quotes the suggestion when the Manager took it.
 */
async function noteSuggestionDecision(manager: { name: string }, ticketId: number, suggestionId: number, to: Teammate) {
  await recordAssigneeDecision(crmsDatabase(), suggestionId, ticketId, to, manager.name);
}

export type AssignSuggestOutcome = { ok: true; suggestion: AssigneeSuggestion } | { ok: false; reason: AssignSuggestFailure };

/**
 * On a Manager's request only: who should handle this Ticket, and why. Nothing on the Ticket changes; the Manager
 * assigns with their own click. Only Staff are suggested; Managers, Admin, CEO and VP never are.
 */
export async function suggestTicketAssignee(ticketId: number, operationId: string = randomUUID()): Promise<AssignSuggestOutcome> {
  const caller = await requireModule(TICKETS_MODULE);
  const id = Number(ticketId);
  if (shopRole(caller.role) !== "manager") {
    await auditTicketDenied(caller, { type: "ticket", id: Number.isSafeInteger(id) ? id : null }, "ticket.reassigned", "ask for a suggested assignee for", "forbidden", String(operationId));
    return { ok: false, reason: "forbidden" };
  }
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, reason: "not-found" };

  try {
    // Only Staff are suggested: Reassign goes down, and Managers go up through Escalate.
    const candidates = (await loadAssignableStaff(ticketsDatabase)).filter((p) => p.role === "staff");
    return await suggestAssignee(
      { tickets: ticketsDatabase(), crms: crmsDatabase(), aiGate: aiGateFor(caller.id) },
      { id: caller.username, name: caller.name },
      id,
      candidates,
      configuredCompleters(),
      String(operationId),
    );
  } catch (error) {
    console.error("An assignee could not be suggested", error);

    return { ok: false, reason: "unavailable" };
  }
}

/** `ticketIds` are the Tickets the Manager saw; any no longer held by `fromId` are skipped and counted. */
export async function reassignAll(ticketIds: number[], fromId: string, toId: string, reason: string, operationId: string) {
  return move(Array.isArray(ticketIds) ? ticketIds.map(Number) : [], fromId, toId, reason, operationId, true);
}
