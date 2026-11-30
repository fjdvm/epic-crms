"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";

import { openTicket } from "@/features/tickets/new-ticket";
import { auditTicketSuccess } from "@/features/tickets/tickets-audit";
import { database } from "@/lib/db";
import { gatewayFileStorage, sendAppEmail, storefrontTicketUrl } from "@/lib/gateway";
import { RETURNS_MODULE } from "@/lib/portal/config";
import { shopRole } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { ticketsDatabase, ticketsWriterDatabase } from "@/lib/tickets-db";

import { declineReturn } from "./actions";
import type { ReturnChangeResult } from "@/lib/storefront";
import type { ApprovalResult } from "@/features/approvals/workflow";

/** The Lalamove order id of the Order's booking, for the courier claim; null without one or before the table is granted. */
async function lalamoveOrderOf(orderId: number): Promise<string | null> {
  try {
    const [{ present }] = await database()<{ present: boolean }[]>`select to_regclass(${"public.order_lalamove_bookings"}) is not null as present`;
    if (!present) return null;
    const [row] = await database()<{ id: string }[]>`select id from public.order_lalamove_bookings where order_id = ${orderId} order by created_at desc limit 1`;
    return row?.id ?? null;
  } catch {
    return null;
  }
}

/** The shop's published policy, word for word where it matters to the Customer. */
export const COURIER_DAMAGE_REASON = "Damage caused by the courier after a proper handover is not covered by our return policy. We will help you raise it with the courier.";

/**
 * A Manager decides the damage happened in the courier's hands after a proper handover (shop policy, 2026-11-30): the
 * Return is declined with the policy reason, and a Support Ticket opens so the team helps the Customer raise it with the
 * courier. A person decides both; nothing here is automatic. The Ticket's first Message is what the Customer reads.
 */
export async function declineAsCourierDamage(id: number): Promise<(ReturnChangeResult | ApprovalResult) & { ticketId?: number; ticketError?: string }> {
  const staff = await requireModule(RETURNS_MODULE);
  if (shopRole(staff.role) !== "manager") return { ok: false, reason: "A Manager decides Returns." };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  const [current] = await database()<{ order_id: number; customer_id: string; courier: string | null; tracking: string | null }[]>`
    select r.order_id, o.customer_id, to_jsonb(o)->>'courier' as courier, to_jsonb(o)->>'courier_tracking_url' as tracking
    from public.order_returns r join public.orders o on o.id = r.order_id where r.id = ${id}`;
  if (!current) return { ok: false, reason: "Return was not found." };

  const declined = await declineReturn(id, COURIER_DAMAGE_REASON);
  if (!declined.ok) return declined;

  const courier = current.courier ?? "the courier";
  const lalamoveId = await lalamoveOrderOf(current.order_id);
  const booking = [lalamoveId ? `Lalamove order ${lalamoveId}` : null, current.tracking ? `tracking link ${current.tracking}` : null].filter(Boolean).join(", ");
  try {
    const ticket = await openTicket(ticketsWriterDatabase(), ticketsDatabase(), { id: staff.username, name: staff.name }, {
      subject: `Courier damage on Order #${current.order_id} (RMA-${id}): help raise it with ${courier}`,
      customerId: current.customer_id, orderId: current.order_id, priority: "normal",
      description: `We're sorry your order arrived damaged. ${COURIER_DAMAGE_REASON} We'll contact ${courier} about Order #${current.order_id}${booking ? ` (${booking})` : ""} and keep you posted here. Reply with anything that helps, like photos of the package as it arrived.`,
    }, { storefrontTicketUrl, sendEmail: sendAppEmail, storage: gatewayFileStorage, afterSave: after });
    if (!ticket.ok) return { ...declined, ticketError: `The Return was declined, but the Ticket could not be opened (${ticket.reason}). Open one from Support.` };
    await auditTicketSuccess(staff, { type: "ticket", id: ticket.id }, "ticket.opened", "opened", { orderId: current.order_id, returnId: id, cause: "courier-damage" }, JSON.stringify(["courier-damage", id]));
    revalidatePath("/tickets");
    revalidatePath(`/returns/${id}`);
    return { ...declined, ticketId: ticket.id };
  } catch (error) {
    console.error("The courier-damage Ticket could not be opened", error);
    return { ...declined, ticketError: "The Return was declined, but the Ticket could not be opened. Open one from Support." };
  }
}
