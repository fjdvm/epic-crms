"use server";

import { configuredStructuredModels } from "@/lib/ai/structured";
import { database } from "@/lib/db";
import { FULFILMENT_MODULE, ORDERS_MODULE } from "@/lib/portal/config";
import { canWork, READ_ONLY_REASON } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";

import { draftReason, type CancelReasonDraft, type CancelReasonFacts } from "./cancel-reason-draft";
import { CANCEL_REASON_KINDS, DRAFT_UNAVAILABLE, type CancelReasonKind } from "./cancel-reason-kinds";

/**
 * The ✨ in a cancel modal: AI writes a reason for the person to read and edit. It only fills the field; the person still
 * confirms the cancellation, and the audit records that the reason was AI-drafted under their name.
 */
export async function draftCancelReason(id: number, kind: CancelReasonKind, hint = ""): Promise<CancelReasonDraft> {
  if (!(CANCEL_REASON_KINDS as readonly string[]).includes(kind)) return { ok: false, reason: DRAFT_UNAVAILABLE };
  // The same Module the matching cancel button needs: a dispatched Order is cancelled from Fulfilment.
  const staff = await requireModule(kind === "dispatched" ? FULFILMENT_MODULE : ORDERS_MODULE);
  if (!canWork(staff)) return { ok: false, reason: READ_ONLY_REASON };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Order number." };
  let facts: CancelReasonFacts | undefined;
  try {
    const [row] = await database()<{ status: string; payment_method: string; paid: boolean; fulfillment_method: string; senior_pwd_pending: boolean; fee_quoted: boolean }[]>`
      select status, payment_method, paid_at is not null as paid, fulfillment_method, delivery_fee_in_centavos is not null as fee_quoted,
        exists (select 1 from public.senior_pwd_verifications v where v.id = o.senior_pwd_verification_id and v.status = 'pending') as senior_pwd_pending
      from public.orders o where o.id = ${id}`;
    if (row) facts = {
      status: row.status, paymentMethod: row.payment_method, paid: row.paid, fulfilment: row.fulfillment_method,
      seniorPwdPending: row.senior_pwd_pending, deliveryFeeQuoted: row.fee_quoted,
    };
  } catch {
    return { ok: false, reason: DRAFT_UNAVAILABLE };
  }
  if (!facts) return { ok: false, reason: "Order was not found." };
  return draftReason(kind, facts, typeof hint === "string" ? hint : "", configuredStructuredModels());
}
