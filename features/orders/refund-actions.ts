"use server";

import { hasRefusedCharacter } from "@/lib/validation/normalize";
import { revalidatePath } from "next/cache";

import { recordUpload } from "@/features/files/server";
import { randomUUID } from "node:crypto";

import { recordAudit, staffAuditActor, type AuditEvent } from "@/lib/audit-trail";
import { recordDurably } from "@/lib/durable-audit";
import { gatewayAuditTrail } from "@/lib/gateway";
import { ORDERS_MODULE, PAYMENTS_MODULE } from "@/lib/portal/config";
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

/** A Manager records that they sent a refund Xendit could not send by hand, with the transfer's proof and reference. */
export async function recordRefundByHand(refundId: string, proof: string, reference: string): Promise<RefundResult> {
  if (!ID.test(refundId)) return { ok: false, reason: "Choose a refund." };
  const ref = typeof reference === "string" ? reference.trim() : "";
  if (ref.length < 4 || ref.length > 100 || hasRefusedCharacter(ref)) return { ok: false, reason: "Enter the transfer reference, 4 to 100 characters." };
  const staff = await requireModule(ORDERS_MODULE);
  // The transfer reference goes to the storefront's refund record, never into the audit log.
  return audited("refund.sent_by_hand", (name) => `${name} recorded refund ${refundId} as sent by hand, with the transfer's proof.`, refundId, async () => {
    const upload = await recordUpload(ORDERS_MODULE, proof, staff.username);
    if (!upload) return { ok: false, reason: "Choose a confirmed proof screenshot uploaded by you." };
    return recordStorefrontManualRefund(refundId, { proofFileId: upload.fileId, reference: ref, recordedByName: staff.name });
  }, ORDERS_MODULE);
}

/** Starts the refund of a paid Order that was cancelled while its refund could not start. Never refunds twice. */
export async function restartCancelledOrderRefund(orderId: number): Promise<RefundResult> {
  if (!Number.isSafeInteger(orderId) || orderId < 1) return { ok: false, reason: "Invalid Order number." };
  const staff = await requireModule(ORDERS_MODULE);
  return audited("refund.restarted", (name) => `${name} started the refund for cancelled Order #${orderId}.`, `order-${orderId}`,
    () => restartOrderRefund(orderId, staff.name), ORDERS_MODULE);
}
