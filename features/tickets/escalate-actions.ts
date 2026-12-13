"use server";

import { signalStaff } from "@/features/live/staff-signal";
import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { portalGateway } from "@/features/notifications/portal-gateway";
import { nudgeStaff } from "@/features/notifications/staff-live";
import { syncNotificationCopies } from "@/features/notifications/sync";
import { crmsDatabase } from "@/lib/crms-db";
import { gatewayAuditTrail } from "@/lib/gateway";
import { TICKETS_MODULE } from "@/lib/portal/config";
import { canWork, READ_ONLY_REFUSAL, shopRole } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { ticketsDatabase, ticketsWriterDatabase } from "@/lib/tickets-db";

import { id as idField } from "@/lib/validation/fields";

import { auditTicketDenied } from "./tickets-audit";
import { escalateTicket, sendBackEscalation, takeEscalation, type ManagerRecipient } from "./escalate";
import type { EscalateFailure, EscalationReason } from "./escalate-reasons";
import { takeOverTicket } from "./take-over";

export type EscalateOutcome = { ok: true; /** How many Managers an escalation alerted. */ alerted?: number } | { ok: false; reason: EscalateFailure | "read-only" };

/** Every Manager the Portal says holds the Tickets Module, by Ticket username. */
async function managers(): Promise<ManagerRecipient[]> {
  const staff = await portalGateway().recipients();

  return staff.flatMap((p) =>
    p.username && p.name?.trim() && p.modules.includes(TICKETS_MODULE) && shopRole(p.role ?? "") === "manager"
      ? [{ username: p.username, name: p.name }]
      : [],
  );
}

function deps() {
  return { tickets: ticketsWriterDatabase(), read: ticketsDatabase(), crms: crmsDatabase(), audit: gatewayAuditTrail };
}

/** Run one escalation action as a Staff member who holds the Tickets Module, then refresh what it touches. */
async function act(
  ticketId: number,
  attempt: { action: string; what: string },
  token: string | undefined,
  run: (staff: Awaited<ReturnType<typeof requireModule>>) => Promise<EscalateOutcome>,
): Promise<EscalateOutcome> {
  const staff = await requireModule(TICKETS_MODULE);
  // A refused or failed attempt is one `failure` Audit Event with the same action name as the success event.
  const denied = (reason: string) => auditTicketDenied(staff, { type: "ticket", id: ticketId }, attempt.action, attempt.what, reason, token);
  if (!canWork(staff)) {
    await denied(READ_ONLY_REFUSAL.reason);
    return READ_ONLY_REFUSAL as EscalateOutcome;
  }
  if (!idField().safeParse(ticketId).success) {
    await denied("not-found");
    return { ok: false, reason: "not-found" };
  }

  try {
    const result = await run(staff);

    if (result.ok) {
      revalidatePath("/tickets");
      signalStaff("tickets");
      revalidatePath(`/tickets/${ticketId}`);
      // Best effort: the alerts are already saved; these only make them appear sooner.
      after(async () => {
        await syncNotificationCopies().catch(() => {});
        await nudgeStaff().catch(() => {});
      });
    }

    if (!result.ok) await denied(result.reason);

    return result;
  } catch (error) {
    console.error("Escalation could not be saved", error);
    await denied("unavailable");

    return { ok: false, reason: "unavailable" };
  }
}

/** The Claimer asks every Manager for help. */
export async function escalate(ticketId: number, reason: EscalationReason, note: string, operationId?: string): Promise<EscalateOutcome> {
  return act(Number(ticketId), { action: "ticket.escalated", what: "escalate" }, operationId, async (staff) =>
    escalateTicket(deps(), staff, Number(ticketId), { reason, note: String(note ?? "") }, await managers(), operationId || randomUUID()),
  );
}

/** A Manager takes the Ticket and becomes its Claimer. */
export async function takeEscalated(ticketId: number, operationId?: string): Promise<EscalateOutcome> {
  return act(Number(ticketId), { action: "ticket.escalation-taken", what: "take the escalation of" }, operationId, (staff) => takeEscalation(deps(), staff, Number(ticketId), operationId || randomUUID()));
}

/** A Manager sends the Ticket back to its Claimer with a note. */
export async function sendBack(ticketId: number, note: string, operationId?: string): Promise<EscalateOutcome> {
  return act(Number(ticketId), { action: "ticket.escalation-sent-back", what: "send back the escalation of" }, operationId, (staff) => sendBackEscalation(deps(), staff, Number(ticketId), String(note ?? ""), operationId || randomUUID()));
}


/** A Manager-level person claims a Ticket for themselves from `fromId`, the Claimer they saw. */
export async function takeOver(ticketId: number, fromId: string, operationId?: string): Promise<EscalateOutcome> {
  return act(Number(ticketId), { action: "ticket.reassigned", what: "claim" }, operationId, (staff) =>
    takeOverTicket(deps(), staff, Number(ticketId), String(fromId ?? ""), operationId || randomUUID()));
}
