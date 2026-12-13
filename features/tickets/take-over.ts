import { shopRole } from "@/lib/portal/roles";

import { openEscalatedIds, takeEscalation, type Actor, type EscalateDeps, type EscalateResult } from "./escalate";
import { reassignTickets } from "./reassign";

/** The reason the Ticket's activity, the previous Claimer's alert and the audit event give for a takeover. */
export const TAKE_OVER_REASON = "Claimed by a Manager.";

/**
 * A Manager-level person (Admin, CEO and VP included) claims a Ticket for themselves from whoever holds it. It is the
 * same move as Reassign, so the previous Claimer is told, the Ticket's activity shows it and it is audited as
 * `ticket.reassigned` under their name. It is a self-claim, not an assignment: nobody else assigns Admin, CEO or VP a
 * Ticket. An escalated Ticket is taken as Take ticket does, which also closes the escalation. `fromId` is the Claimer
 * the Manager saw; if someone else holds it now, nothing moves.
 */
export async function takeOverTicket(
  deps: EscalateDeps,
  manager: Actor,
  ticketId: number,
  fromId: string,
  operationId: string,
): Promise<EscalateResult> {
  if (shopRole(manager.role) !== "manager") return { ok: false, reason: "forbidden" };
  if (!fromId || fromId === manager.username) return { ok: false, reason: "claimer-changed" };

  if ((await openEscalatedIds(deps.crms)).includes(ticketId)) return takeEscalation(deps, manager, ticketId, operationId);

  const [ticket] = await deps.read<{ customer_id: string; full_name: string }[]>`
    select c.id as customer_id, c.full_name from tickets t join customers c on c.id = t.customer_id where t.id = ${ticketId}`;
  if (!ticket) return { ok: false, reason: "not-found" };

  const moved = await reassignTickets({ tickets: deps.tickets, crms: deps.crms, audit: deps.audit }, manager, {
    ticketIds: [ticketId],
    fromId,
    to: { id: manager.username, name: manager.name, role: "manager" },
    reason: TAKE_OVER_REASON,
    operationId: `claim:${operationId}`,
    bulk: false,
    customer: { id: ticket.customer_id, name: ticket.full_name },
  });
  if (moved.ok) return { ok: true };
  if (moved.reason === "not-found" || moved.reason === "completed" || moved.reason === "forbidden") return { ok: false, reason: moved.reason };

  // Unclaimed since, held by someone else now, or already theirs: the Manager reloads to see who has it.
  return { ok: false, reason: "claimer-changed" };
}
