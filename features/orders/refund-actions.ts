"use server";

import { revalidatePath } from "next/cache";

import { recordUpload } from "@/features/files/server";
import { recordAudit, staffAuditActor } from "@/lib/audit-trail";
import { gatewayAuditTrail } from "@/lib/gateway";
import { ORDERS_MODULE, PAYMENTS_MODULE } from "@/lib/portal/config";
import { shopRole } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { checkStorefrontRefund, recordStorefrontManualRefund, restartOrderRefund, retryStorefrontRefund, type RefundResult } from "@/lib/storefront";

const ID = /^ref_[A-Za-z0-9_-]{1,80}$/;
const MANAGER_ONLY = "Only a Manager decides refunds.";

async function audited(action: string, description: (name: string) => string, refundId: string, run: () => Promise<RefundResult>, module = PAYMENTS_MODULE): Promise<RefundResult> {
  const staff = await requireModule(module);
  if (shopRole(staff.role) !== "manager") return { ok: false, reason: MANAGER_ONLY };
  const result = await run();
  await recordAudit(gatewayAuditTrail, {
    action, module, outcome: result.ok ? "success" : "failure", actor: staffAuditActor(staff),
    target: { type: "refund", id: refundId, display_name: refundId },
    description: result.ok ? description(staff.name) : `${staff.name} could not ${action.replace("refund.", "")} refund ${refundId}: ${result.reason}`,
    metadata: result.ok ? { status: result.refund.status, orderId: result.refund.orderId, amountInCentavos: result.refund.amountInCentavos } : { reason: result.reason },
    occurred_at: new Date().toISOString(), operationId: `${action}:${refundId}:${Date.now()}`,
  });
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

/** A Manager records that they sent a refund Xendit could not send by hand, with the transfer's proof and reference. */
export async function recordRefundByHand(refundId: string, proof: string, reference: string): Promise<RefundResult> {
  if (!ID.test(refundId)) return { ok: false, reason: "Choose a refund." };
  const ref = typeof reference === "string" ? reference.trim() : "";
  if (ref.length < 4 || ref.length > 100 || /[<>\u0000-\u001f]/.test(ref)) return { ok: false, reason: "Enter the transfer reference, 4 to 100 characters." };
  const staff = await requireModule(ORDERS_MODULE);
  if (shopRole(staff.role) !== "manager") return { ok: false, reason: MANAGER_ONLY };
  const upload = await recordUpload(ORDERS_MODULE, proof, staff.username);
  if (!upload) return { ok: false, reason: "Choose a confirmed proof screenshot uploaded by you." };
  return audited("refund.sent_by_hand", (name) => `${name} recorded refund ${refundId} as sent by hand, reference ${ref}.`, refundId,
    () => recordStorefrontManualRefund(refundId, { proofFileId: upload.fileId, reference: ref, recordedByName: staff.name }), ORDERS_MODULE);
}

/** Starts the refund of a paid Order that was cancelled while its refund could not start. Never refunds twice. */
export async function restartCancelledOrderRefund(orderId: number): Promise<RefundResult> {
  if (!Number.isSafeInteger(orderId) || orderId < 1) return { ok: false, reason: "Invalid Order number." };
  const staff = await requireModule(ORDERS_MODULE);
  if (shopRole(staff.role) !== "manager") return { ok: false, reason: MANAGER_ONLY };
  return audited("refund.restarted", (name) => `${name} started the refund for cancelled Order #${orderId}.`, `order-${orderId}`,
    () => restartOrderRefund(orderId, staff.name), ORDERS_MODULE);
}
