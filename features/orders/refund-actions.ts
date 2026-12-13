"use server";

import { hasRefusedCharacter } from "@/lib/validation/normalize";
import { revalidatePath } from "next/cache";

import { recordUpload } from "@/features/files/server";
import { randomUUID } from "node:crypto";

import { recordAudit, staffAuditActor, type AuditEvent } from "@/lib/audit-trail";
import { recordDurably } from "@/lib/durable-audit";
import { gatewayAuditTrail } from "@/lib/gateway";
import { ORDERS_MODULE, PAYMENTS_MODULE, RETURNS_MODULE } from "@/lib/portal/config";
import { formatPesos } from "@/features/customer-profiles/format";
import { shopRole } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { checkStorefrontRefund, payStorefrontRefundToAccount, recordStorefrontManualRefund, restartOrderRefund, retryStorefrontRefund, type RefundResult } from "@/lib/storefront";

const ID = /^ref_[A-Za-z0-9_-]{1,80}$/;
const MANAGER_ONLY = "Only a Manager decides refunds.";

/**
 * Each refund step is one Audit Event under the Manager's name. A step that moved or recorded money is saved as a pending
 * audit record first (#841), so a gateway outage cannot lose it; a refusal is recorded best effort with the reason.
 */
async function audited(action: string, description: (name: string) => string, refundId: string, run: () => Promise<RefundResult>, module = PAYMENTS_MODULE, extra: Record<string, unknown> = {}): Promise<RefundResult> {
  const staff = await requireModule(module);
  const verb = action.replace("refund.", "").replaceAll("_", " ");
  const event = (outcome: "success" | "failure", text: string, metadata: Record<string, unknown>): AuditEvent => ({
    action, module, outcome, actor: staffAuditActor(staff), target: { type: "refund", id: refundId, display_name: refundId },
    description: text, metadata, occurred_at: new Date().toISOString(), operationId: `${action}:${refundId}:${randomUUID()}`,
  });
  if (shopRole(staff.role) !== "manager") {
    await recordAudit(gatewayAuditTrail, event("failure", `${staff.name} could not ${verb} refund ${refundId}: ${MANAGER_ONLY}`, { reason: MANAGER_ONLY }));
    return { ok: false, reason: MANAGER_ONLY };
  }
  const result = await run();
  if (result.ok) await recordDurably(event("success", description(staff.name), { status: result.refund.status, orderId: result.refund.orderId, amountInCentavos: result.refund.amountInCentavos, ...extra }));
  else await recordAudit(gatewayAuditTrail, event("failure", `${staff.name} could not ${verb} refund ${refundId}: ${result.reason}`, { reason: result.reason }));
  if (result.ok) revalidatePath("/transactions");
  return result;
}

/** A Manager sends again a refund Xendit clearly refused. Money moves, so it waits for the server. */
export async function retryRefund(refundId: string): Promise<RefundResult> {
  if (!ID.test(refundId)) return { ok: false, reason: "Choose a refund." };
  return audited("refund.retried", (name) => `${name} sent refund ${refundId} again through Xendit.`, refundId, () => retryStorefrontRefund(refundId));
}

/** A Manager asks Xendit about a refund it has not confirmed. It never sends the money twice. */
export async function checkRefundWithXendit(refundId: string): Promise<RefundResult> {
  if (!ID.test(refundId)) return { ok: false, reason: "Choose a refund." };
  return audited("refund.checked", (name) => `${name} checked refund ${refundId} with Xendit.`, refundId, () => checkStorefrontRefund(refundId));
}

/**
 * A Manager pays a GCash or Maya refund Xendit refused to an account instead (epic-crms#914). The refund waits for the
 * Customer's GCash, Maya or bank account and they are emailed the link; Xendit pays it out once they save it.
 */
export async function payRefundToAccount(refundId: string): Promise<RefundResult> {
  if (!ID.test(refundId)) return { ok: false, reason: "Choose a refund." };
  // Recorded as a retry by another rail: the audit-logs catalog has no separate Action for it.
  return audited("refund.retried", (name) => `${name} switched refund ${refundId} to a payout to an account; the Customer was emailed the account link.`,
    refundId, () => payStorefrontRefundToAccount(refundId), PAYMENTS_MODULE, { switchedToPayout: true, rail: "xendit-payout" });
}

/** The Refunded dialog's upload and audit are filed under Returns (Refund requests) or Orders (an Order, Transactions). */
const MARK_MODULES = [RETURNS_MODULE, ORDERS_MODULE] as const;
export type MarkRefundedModule = (typeof MARK_MODULES)[number];

/** "₱1,234.50" or "1234.5" in centavos; null when it is not an amount with up to 2 decimals. */
function pesosToCentavos(value: unknown): number | null {
  const clean = typeof value === "string" ? value.replace(/[₱,\s]/g, "") : "";
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** What a Manager enters after sending a refund by hand: the amount sent, the reference number and the screenshot's upload. */
export interface MarkRefundedInput { amount: string; reference: string; proof: string }

/** Checks the Refunded dialog's fields; the reason is shown in the dialog as it is. */
export async function checkMarkRefunded(input: MarkRefundedInput): Promise<{ ok: true; amountInCentavos: number; reference: string } | { ok: false; reason: string }> {
  const amountInCentavos = pesosToCentavos(input?.amount);
  if (amountInCentavos === null || amountInCentavos <= 0) return { ok: false, reason: "Enter the amount sent, more than ₱0.00." };
  const reference = typeof input?.reference === "string" ? input.reference.trim() : "";
  if (reference.length < 4 || reference.length > 100 || hasRefusedCharacter(reference)) return { ok: false, reason: "Enter the reference number, 4 to 100 characters." };
  if (typeof input?.proof !== "string" || !input.proof) return { ok: false, reason: "Attach a screenshot of the transfer." };
  return { ok: true, amountInCentavos, reference };
}

/**
 * A Manager sent a refund outside the system and marks it Refunded (owner's decision, 2026-12-13), with the amount sent,
 * the reference number and a screenshot of the transfer. Money moved, so it waits for the server and is audited durably
 * under the Manager's name. The Customer sees the reference number and the screenshot on the storefront.
 */
export async function markRefunded(refundId: string, input: MarkRefundedInput, module: MarkRefundedModule = ORDERS_MODULE): Promise<RefundResult> {
  if (!ID.test(refundId)) return { ok: false, reason: "Choose a refund." };
  if (!MARK_MODULES.includes(module)) return { ok: false, reason: "Choose a refund." };
  const checked = await checkMarkRefunded(input);
  if (!checked.ok) return checked;
  const staff = await requireModule(module);
  // The reference number and the account go to the storefront's refund record, never into the audit log.
  const result = await audited("refund.sent_by_hand", (name) => `${name} marked refund ${refundId} Refunded: ${formatPesos(checked.amountInCentavos)} sent by hand, with the transfer's screenshot.`, refundId, async () => {
    const upload = await recordUpload(module, input.proof, staff.username);
    if (!upload) return { ok: false, reason: "Attach a screenshot of the transfer uploaded by you." };
    return recordStorefrontManualRefund(refundId, { amountInCentavos: checked.amountInCentavos, proofFileId: upload.fileId, reference: checked.reference, recordedByName: staff.name });
  }, module, { amountSentInCentavos: checked.amountInCentavos });
  if (result.ok) {
    revalidatePath("/refund-requests");
    revalidatePath(`/orders/${result.refund.orderId}`);
    if (result.refund.source === "return") revalidatePath(`/refund-requests/${result.refund.sourceId}`);
  }
  return result;
}

/** Starts the refund of a paid Order that was cancelled while its refund could not start. Never refunds twice. */
export async function restartCancelledOrderRefund(orderId: number): Promise<RefundResult> {
  if (!Number.isSafeInteger(orderId) || orderId < 1) return { ok: false, reason: "Invalid Order number." };
  const staff = await requireModule(ORDERS_MODULE);
  return audited("refund.restarted", (name) => `${name} started the refund for cancelled Order #${orderId}.`, `order-${orderId}`,
    () => restartOrderRefund(orderId, staff.name), ORDERS_MODULE);
}
