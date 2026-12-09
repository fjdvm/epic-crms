"use server";
import { formatPesos } from "@/features/customer-profiles/format";

import { hasRefusedCharacter } from "@/lib/validation/normalize";
import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";

import { database } from "@/lib/db";
import { crmsDatabase } from "@/lib/crms-db";
import { recordAudit, staffAuditActor } from "@/lib/audit-trail";
import { deliverGatewayAuditEvent, gatewayAuditTrail, gatewayFileStorage } from "@/lib/gateway";
import { deliverPendingAudits, savePendingAudit } from "@/lib/pending-audit";
import { FULFILMENT_MODULE, ORDERS_MODULE, PAYMENTS_MODULE } from "@/lib/portal/config";
import type { Staff } from "@/lib/portal/client";
import { canWork, shopRole, READ_ONLY_REASON } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import type { ApprovalResult } from "@/features/approvals/workflow";
import { isOccurrence, isStatusEmailKind, RETURN_REFUNDED_EMAIL, STATUS_EMAILS } from "./status-emails";
import { cancelStorefrontItems, decideCancelRequest, changeOrderCourier, changeOrderStatus, bookStorefrontLalamove, recordStorefrontCodCash, type LalamoveBooking, resendOrderEmail, type ConfirmedAmounts, type CodCollection, type CourierBooking, type OrderChangeResult } from "@/lib/storefront";
import { checkBooking, linkProblem, RIDER_NOTE_MAX, type CourierInput, type DispatchRecord } from "./dispatch-record";
import { loadDispatchRecord } from "./dispatch-record-read";
import { COD_CHOICES, COD_CHOICE_LABELS, type CodChoice } from "./cod-flags";
import { accountFitsMethod } from "./payment-account-options";

import { CANCELLABLE_STATUSES, failedEmails, loadOrder } from "./orders";
import { feeRefusal, freeDeliveryRule, type FreeDeliveryRule } from "./free-delivery";
import { paymentRows, type PaymentsResult } from "./payments";
import { CUSTOMER_ASKED_TO_CANCEL, loadFulfilmentBoard, type FulfilmentBoardResult, readyToPrepare } from "./fulfilment";

interface CurrentOrder {
  status: string;
  /** Set once the Customer's money arrived; cancelling then refunds it, so a Manager decides. */
  paid_at: Date | null;
  fulfillment_method: string;
  payment_method: string;
  subtotal_in_centavos: number;
  delivery_fee_in_centavos: number | null;
  /** The free-delivery rule saved on the Order when it was placed; a null threshold means it was not judged yet. */
  free_delivery: boolean;
  free_delivery_threshold_in_centavos: number | null;
  /** The total saved at confirmation; null before then. */
  total_in_centavos: number | null;
  payment_proof_submitted_at: Date | null;
  payment_proof_rejected_at: Date | null;
  payment_proof_rejections: number;
}

const ALREADY_CHANGED = "Order already changed; refresh it before trying again.";

/** Authorize every direct call before reading Orders or using the service credential. */
async function act<R extends OrderChangeResult | ApprovalResult = OrderChangeResult>(
  id: number,
  run: (order: CurrentOrder, staff: Staff) => Promise<R>,
  requiredModule: string = ORDERS_MODULE,
  audit?: { action: string; description?: (staff: Staff) => string; metadata?: Record<string, unknown>; durable?: boolean; attempt?: string; saved?: () => boolean },
): Promise<R | OrderChangeResult> {
  // Portal redirects must propagate, rather than becoming an application error.
  const staff = await requireModule(requiredModule);
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Order number." };

  let result: R;
  // `audit.attempt` names what was tried ("confirm"); with it, a refused or failed attempt is an Audit Event too (#744).
  const refused = async <T extends OrderChangeResult>(refusal: T): Promise<T> => {
    if (audit?.attempt) await auditOrderDenied(id, staff, requiredModule, audit.action, audit.attempt, refusal.ok ? "Refused." : refusal.reason);
    return refusal;
  };
  if (!canWork(staff)) return refused({ ok: false, reason: READ_ONLY_REASON });
  try {
    const [order] = await database()<CurrentOrder[]>`
      select status, paid_at, fulfillment_method, payment_method, subtotal_in_centavos, delivery_fee_in_centavos, payment_proof_submitted_at,
        o.total_in_centavos,
        coalesce((to_jsonb(o) ->> 'free_delivery')::boolean, false) as free_delivery,
        (to_jsonb(o) ->> 'free_delivery_threshold_in_centavos')::bigint::float8 as free_delivery_threshold_in_centavos,
        payment_proof_rejected_at, payment_proof_rejections
      from public.orders o where o.id = ${id}`;
    if (!order) return { ok: false, reason: "Order was not found." };
    result = await run(order, staff);
  } catch {
    return refused({ ok: false, reason: "Order is temporarily unavailable." });
  }

  // Order writes are never optimistic, and a refusal must not look like a changed Order.
  if (result.ok) {
    if (audit?.description) {
      if (audit.durable) await auditOrderDurably(id, staff, requiredModule, audit.action, audit.description(staff), audit.metadata);
      else await auditOrder(id, staff, requiredModule, audit.action, audit.description(staff), audit.metadata);
    }
    revalidatePath(`/orders/${id}`);
    revalidatePath("/orders");
    revalidatePath("/transactions");
    revalidatePath("/delivery");
    revalidatePath("/customer-profiles", "layout");
  } else if (audit?.attempt && !audit.saved?.()) {
    await refused({ ok: false, reason: result.reason });
  }
  return result;
}

/** These transitions and the Delivery photo attachment happen at most once per Order. */
async function auditOrder(id: number, staff: Staff, module: string, action: string, description: string, metadata?: Record<string, unknown>) {
  await recordAudit(gatewayAuditTrail, orderEvent(id, staff, module, action, description, metadata));
}

function orderEvent(id: number, staff: Staff, module: string, action: string, description: string, metadata?: Record<string, unknown>, outcome: "success" | "failure" = "success", operationId = `order:${id}:${action}`) {
  return {
    action, module, outcome, actor: staffAuditActor(staff),
    target: { type: "order", id: String(id), display_name: `Order #${id}` },
    description, ...(metadata ? { metadata } : {}), occurred_at: new Date().toISOString(), operationId,
  };
}

/**
 * Money and Manager-approval actions (#743): the event is saved as a pending audit record first, then delivered to the Portal
 * (with any older pending records) and retried later if the gateway is down. Delivery never blocks or undoes the action.
 * The saved change itself lives in the storefront, so the record is saved right after it is confirmed rather than in one
 * database transaction; if CREOMS cannot save the record, the event falls back to the best-effort path.
 */
async function auditOrderDurably(id: number, staff: Staff, module: string, action: string, description: string, metadata?: Record<string, unknown>) {
  const event = orderEvent(id, staff, module, action, description, metadata);
  try {
    await savePendingAudit(crmsDatabase(), event);
  } catch (error) {
    console.error("The pending audit record could not be saved", error);
    await recordAudit(gatewayAuditTrail, event);
    return;
  }
  try {
    await deliverPendingAudits(crmsDatabase(), deliverGatewayAuditEvent);
  } catch (error) {
    console.error("Pending audit records could not be delivered", error);
  }
}

/**
 * A refused or failed attempt (#744): outcome failure, the reason in the description, ids only in the metadata. The same person
 * refused for the same reason on the same Order keeps one identity, so a replay records one event.
 */
async function auditOrderDenied(id: number, staff: Staff, module: string, action: string, attempt: string, reason: string) {
  const key = createHash("sha256").update(`${attempt}\n${reason}`).digest("hex").slice(0, 16);
  await recordAudit(gatewayAuditTrail, orderEvent(id, staff, module, action, `${staff.name} could not ${attempt} Order #${id}: ${reason}`,
    { reason }, "failure", `order:${id}:${action}:denied:${staff.id}:${key}`));
}

/** What Staff chose on a flagged Cash on Delivery Order, worded for the log; nothing when there was none. */
function choiceNote(choice?: CodChoice): string {
  return choice && COD_CHOICES.includes(choice) ? ` after choosing "${COD_CHOICE_LABELS[choice]}"` : "";
}

const pesos = formatPesos;

/**
 * The final amounts for a confirmation, worked out from what the server holds. Staff confirm the total
 * they saw; if it no longer matches, nothing is sent or saved.
 */
function finalAmounts(order: CurrentOrder, staff: Staff, deliveryFeeInCentavos: number, expectedTotalInCentavos: number):
  { ok: true; amounts: ConfirmedAmounts } | { ok: false; reason: string } {
  const totalInCentavos = order.subtotal_in_centavos + deliveryFeeInCentavos;
  if (expectedTotalInCentavos !== totalInCentavos) {
    return { ok: false, reason: `The total is now ${pesos(totalInCentavos)}, not ${pesos(Number.isFinite(expectedTotalInCentavos) ? expectedTotalInCentavos : 0)}. Refresh the Order before confirming.` };
  }
  return { ok: true, amounts: { subtotalInCentavos: order.subtotal_in_centavos, deliveryFeeInCentavos, totalInCentavos, staffId: staff.id, staffName: staff.name } };
}

const amountsMetadata = (a: { subtotalInCentavos: number; deliveryFeeInCentavos: number; totalInCentavos: number }) => ({
  subtotal_in_centavos: a.subtotalInCentavos,
  delivery_fee_in_centavos: a.deliveryFeeInCentavos, total_in_centavos: a.totalInCentavos,
});

/** Quote in integer centavos; the storefront confirms the Delivery Order in the same write, after checking the final amounts. */
export async function quoteDeliveryFee(id: number, deliveryFeeInCentavos: number, expectedTotalInCentavos: number, codChoice?: CodChoice, paymentAccountId?: string): Promise<OrderChangeResult> {
  let confirmed: ConfirmedAmounts | undefined;
  let freeDelivery: FreeDeliveryRule | undefined;
  return act(id, async (order, staff) => {
    if (!Number.isSafeInteger(deliveryFeeInCentavos) || deliveryFeeInCentavos < 0) {
      return { ok: false, reason: "Enter a nonnegative whole number of centavos." };
    }
    if (order.fulfillment_method !== "delivery") {
      return { ok: false, reason: "Only a placed Delivery Order can be quoted." };
    }
    if (!CANCELLABLE_STATUSES.includes(order.status) || order.delivery_fee_in_centavos !== null) return { ok: false, reason: ALREADY_CHANGED };
    if (paymentAccountId !== undefined && (typeof paymentAccountId !== "string" || paymentAccountId.length > 100 || !(await accountFitsMethod(paymentAccountId, order.payment_method)))) {
      return { ok: false, reason: "That Payment account does not match how the Customer chose to pay. Pick another." };
    }
    const rule = await freeDeliveryRule(database(), { freeDelivery: order.free_delivery, thresholdInCentavos: order.free_delivery_threshold_in_centavos },
      order.subtotal_in_centavos);
    const refusal = feeRefusal(rule, deliveryFeeInCentavos);
    if (refusal) return { ok: false, reason: refusal };
    freeDelivery = rule.qualifies ? rule : undefined;
    const final = finalAmounts(order, staff, deliveryFeeInCentavos, expectedTotalInCentavos);
    if (!final.ok) return final;
    confirmed = final.amounts;
    return changeOrderStatus(id, { status: "confirmed", deliveryFeeInCentavos, amounts: final.amounts, ...(paymentAccountId ? { paymentAccountId } : {}) }, order.status === "placed" ? "confirmed" : order.status);
  }, ORDERS_MODULE, {
    action: "order.confirmed", attempt: "confirm",
    description: staff => `${staff.name} ${deliveryFeeInCentavos === 0 ? "quoted free delivery (₱0.00)" : `quoted a Delivery fee of ${pesos(deliveryFeeInCentavos)}`} and confirmed Order #${id}${choiceNote(codChoice)}.`,
    get metadata() {
      if (!confirmed) return undefined;
      const account = paymentAccountId ? { payment_account_id: paymentAccountId } : {};
      return freeDelivery
        ? { ...amountsMetadata(confirmed), ...account, free_delivery_applied: true, free_delivery_threshold_in_centavos: freeDelivery.thresholdInCentavos }
        : { ...amountsMetadata(confirmed), ...account };
    },
  });
}

/** The same cancel limit applies in Orders and Payments. */
/** What the Customer paid for an Order, in centavos: the amount a cancellation refunds. */
const paidTotal = (order: CurrentOrder) => order.total_in_centavos ?? order.subtotal_in_centavos + (order.delivery_fee_in_centavos ?? 0);

const CANCEL_REQUEST_NEEDS_MANAGER = "A Manager decides a Customer's cancel request. It is waiting on Approvals.";
const CANCEL_PAID_NEEDS_MANAGER = "Cancelling a paid Order refunds the Customer, so a Manager decides. Request approval with a reason.";
const CANCEL_NEEDS_REASON = "Say why you are cancelling this Order.";
const CANCEL_REASON_INVALID = "Keep the reason under 500 characters, in plain text.";

/**
 * Cancels an Order, always with a reason: the storefront shows it to the Customer on My orders and in the email. A paid
 * one is refunded by the storefront at once, so it is a Manager's decision: a Manager cancels it directly, and Staff
 * request approval with a reason (the Manager's approval then cancels it under the Manager's name, with that reason).
 */
/** The audit's note that the reason came from the ✨ draft: the person who submitted it accepted it, under their name. */
const aiDraftedMetadata = (aiDrafted: unknown) => (aiDrafted === true ? { ai_drafted_reason: true } : {});

/**
 * A submitted ✨ reason is an accepted AI suggestion: logged as `ai_suggestion.accepted` under the person's name, once
 * the cancellation (or its request to a Manager) went through. Logging never undoes or blocks the cancellation.
 */
async function acceptedAiReason<R extends { ok: boolean }>(staff: Staff, module: string, id: number, kind: string, aiDrafted: unknown, result: R): Promise<R> {
  const sent = result.ok || (result as { approvalId?: string }).approvalId !== undefined;
  if (aiDrafted !== true || !sent) return result;
  try {
    const { approvals } = await import("@/features/approvals/server");
    await approvals().acceptAI(staff, module, `cancel-reason:${kind}`, `order:${id}`);
  } catch {
    // The reason is already in the cancellation's own audit with ai_drafted_reason; this event is a second record.
  }
  return result;
}

const ALREADY_REQUESTED = "A Manager is already reviewing a request to cancel this Order.";
type CancelAction = "order.cancel-paid" | "order.cancel-unpaid" | "order.reject";

/**
 * Turning an Order down is a Manager's decision (owner's decision, 2026-12-04; a paid one also refunds the Customer).
 * A Manager cancels at once; Staff send a request with their reason, and the Manager's approval cancels the Order under the
 * Manager's name with that reason for the Customer. One waiting request per Order, so a Manager never decides it twice.
 */
async function cancelThroughApproval(staff: Staff, order: CurrentOrder, id: number, action: CancelAction, text: string): Promise<OrderChangeResult | ApprovalResult> {
  // An unpaid Order is cancelled as before; a paid one names who cancelled it, because its refund is named after them.
  const named = order.paid_at ? { staffId: staff.username, staffName: staff.name } : {};
  const execute = () => changeOrderStatus(id, { status: "cancelled", reason: text, ...named });
  if (shopRole(staff.role) === "manager") return execute();
  const [waiting] = await crmsDatabase()`select 1 from crms.approval_requests where module = ${ORDERS_MODULE} and target_id = ${String(id)}
    and action in ('order.cancel-paid', 'order.cancel-unpaid', 'order.reject') and status in ('waiting-manager', 'waiting-ceo') limit 1`;
  if (waiting) return { ok: false, reason: ALREADY_REQUESTED };
  const { approvals } = await import("@/features/approvals/server");
  return approvals().run(staff, { module: ORDERS_MODULE, action, targetId: String(id), payload: {}, amountInCentavos: paidTotal(order) }, { reason: text }, execute);
}

async function cancel(id: number, module: string, reason?: string, aiDrafted?: boolean): Promise<OrderChangeResult | ApprovalResult> {
  const text = typeof reason === "string" ? reason.trim() : "";
  // A request sent to a Manager is not a refused cancellation, so it is not audited as one.
  let requested = false;
  return act<OrderChangeResult | ApprovalResult>(id, async (order, staff) => {
    if (!CANCELLABLE_STATUSES.includes(order.status)) {
      return { ok: false, reason: ALREADY_CHANGED };
    }
    const manager = shopRole(staff.role) === "manager";
    if (!text) return { ok: false, reason: order.paid_at && !manager ? CANCEL_PAID_NEEDS_MANAGER : CANCEL_NEEDS_REASON };
    if (text.length > 500 || hasRefusedCharacter(text)) return { ok: false, reason: CANCEL_REASON_INVALID };
    const result = await cancelThroughApproval(staff, order, id, order.paid_at ? "order.cancel-paid" : "order.cancel-unpaid", text);
    if ("approvalId" in result) requested = true;
    return acceptedAiReason(staff, module, id, order.paid_at ? "cancel-paid" : "cancel", aiDrafted, result);
  }, module, {
    action: "order.cancelled", attempt: "cancel", saved: () => requested, description: staff => `${staff.name} cancelled Order #${id}${text ? `: ${text}` : "."}`, ...(text ? { metadata: { reason: text, ...aiDraftedMetadata(aiDrafted) } } : {}),
  });
}

/** Stable line identifiers for the item-cancellation confirmation. */
export async function loadCancellableOrderItems(id: number): Promise<
  { ok: true; items: { id: number; product: string; size: string; quantity: number; price: number }[] } |
  { ok: false; reason: string }
> {
  await requireModule(ORDERS_MODULE);
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Order number." };
  try {
    const items = await database()<{ id: number; product: string; size: string; quantity: number; price: number }[]>`
      select l.id, l.product_name as product, l.size_label as size, l.quantity, l.price_in_centavos as price
      from public.order_lines l join public.orders o on o.id = l.order_id
      where o.id = ${id} and o.status in ('placed', 'confirmed', 'awaiting payment', 'paid', 'preparing') order by l.id`;
    return { ok: true, items };
  } catch { return { ok: false, reason: "Order items are temporarily unavailable." }; }
}

/** Whole line items only; the storefront recalculates the gross subtotal in the same transaction. */
export async function cancelOrderItems(id: number, lineIds: number[]): Promise<OrderChangeResult> {
  return act(id, async (order, staff) => {
    if (!Array.isArray(lineIds) || !lineIds.length || new Set(lineIds).size !== lineIds.length ||
        lineIds.some(lineId => !Number.isSafeInteger(lineId) || lineId < 1)) {
      return { ok: false, reason: "Choose this Order's whole line items to cancel." };
    }
    if (!CANCELLABLE_STATUSES.includes(order.status)) return { ok: false, reason: ALREADY_CHANGED };
    if ((order.status === "paid" || order.status === "preparing" && order.payment_method === "gcash") && shopRole(staff.role) !== "manager") {
      return { ok: false, reason: "Request approval from a CREOMS Manager to cancel paid items." };
    }
    const result = await cancelStorefrontItems(id, lineIds, staff, order.status);
    if (result.ok) await recordAudit(gatewayAuditTrail, {
      action: "order.items_cancelled", module: ORDERS_MODULE, outcome: "success", actor: staffAuditActor(staff),
      target: { type: "order", id: String(id), display_name: `Order #${id}` },
      description: `${staff.name} cancelled items on Order #${id}.`, metadata: { lineIds },
      occurred_at: new Date().toISOString(), operationId: `order:${id}:items-cancelled:${[...lineIds].sort((a,b) => a-b).join("-")}`,
    });
    return result;
  }, ORDERS_MODULE, { action: "order.items_cancelled", attempt: "cancel items on" });
}

/**
 * Turn a placed Order down. It is a cancellation with a required reason the Customer is shown; only a placed Order can be rejected.
 * A Manager rejects it at once; Staff request approval (owner's decision, 2026-12-04).
 */
export async function rejectOrder(id: number, reason: string, aiDrafted?: boolean): Promise<OrderChangeResult | ApprovalResult> {
  const text = typeof reason === "string" ? reason.trim() : "";
  let requested = false;
  return act<OrderChangeResult | ApprovalResult>(id, async (order, staff) => {
    if (!text) return { ok: false, reason: "Say why you are rejecting this Order." };
    if (text.length > 500) return { ok: false, reason: "Keep the reason under 500 characters." };
    if (order.status !== "placed") return { ok: false, reason: ALREADY_CHANGED };
    const result = await cancelThroughApproval(staff, order, id, "order.reject", text);
    if ("approvalId" in result) requested = true;
    return acceptedAiReason(staff, ORDERS_MODULE, id, "reject", aiDrafted, result);
  }, ORDERS_MODULE, {
    action: "order.rejected", attempt: "reject", saved: () => requested, description: staff => `${staff.name} rejected Order #${id}: ${text}`, metadata: { reason: text, ...aiDraftedMetadata(aiDrafted) },
  });
}

/** What the storefront holds for one waiting request on this Order, read fresh so a stale page cannot decide twice. */
async function waitingRequest(id: number, requestId: string): Promise<boolean> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) return false;
  const [row] = await database()`select 1 from public.order_cancel_requests where id = ${requestId} and order_id = ${id} and status = 'waiting'`;
  return Boolean(row);
}

/** A request decided from the Order page leaves Approvals too, under the same Manager's name. */
async function closeOnApprovals(staff: Staff, id: number, result: OrderChangeResult, outcome: "approved" | "declined"): Promise<OrderChangeResult> {
  if (!result.ok) return result;
  try {
    const { approvals } = await import("@/features/approvals/server");
    await approvals().closeRequests(staff, ORDERS_MODULE, "order.cancel-request", String(id), outcome);
  } catch (error) { console.error("Approvals will drop the decided cancel request on its next sync", error); }
  return result;
}

/**
 * A Manager approves a Customer's request to cancel. Requests arrive only in To ship (owner's decision, 2026-12-06): To pay
 * cancels at once on the storefront, and To receive cannot be cancelled. The storefront cancels the Order, releases its stock,
 * refunds a paid Order through Xendit named after the Manager, and emails the Customer, so this is never optimistic.
 */
export async function approveCancelRequest(id: number, requestId: string): Promise<OrderChangeResult> {
  return act(id, async (order, staff) => {
    if (shopRole(staff.role) !== "manager") return { ok: false, reason: CANCEL_REQUEST_NEEDS_MANAGER };
    if (!CANCELLABLE_STATUSES.includes(order.status)) return { ok: false, reason: ALREADY_CHANGED };
    if (!(await waitingRequest(id, requestId))) return { ok: false, reason: "This request was already decided or withdrawn. Refresh the Order." };
    return closeOnApprovals(staff, id, await decideCancelRequest(id, { requestId, decision: "approved" }, { id: staff.username, name: staff.name }), "approved");
  }, ORDERS_MODULE, {
    action: "order.cancel_request_approved", attempt: "approve the cancel request for", description: staff => `${staff.name} approved the Customer's request to cancel Order #${id}.`, metadata: { request_id: requestId },
  });
}

/** Declining keeps the Order as it is and tells the Customer why, so the reason is required. */
export async function declineCancelRequest(id: number, requestId: string, reason: string): Promise<OrderChangeResult> {
  const text = typeof reason === "string" ? reason.trim() : "";
  return act(id, async (_order, staff) => {
    if (shopRole(staff.role) !== "manager") return { ok: false, reason: CANCEL_REQUEST_NEEDS_MANAGER };
    if (!text) return { ok: false, reason: "Say why you are declining this request." };
    if (text.length > 500 || hasRefusedCharacter(text)) return { ok: false, reason: "Keep the reason under 500 characters, in plain text." };
    if (!(await waitingRequest(id, requestId))) return { ok: false, reason: "This request was already decided or withdrawn. Refresh the Order." };
    return closeOnApprovals(staff, id, await decideCancelRequest(id, { requestId, decision: "declined", reason: text }, { id: staff.username, name: staff.name }), "declined");
  }, ORDERS_MODULE, {
    action: "order.cancel_request_declined", attempt: "decline the cancel request for", description: staff => `${staff.name} declined the Customer's request to cancel Order #${id}: ${text}`, metadata: { request_id: requestId, reason: text },
  });
}

export async function cancelOrder(id: number, reason?: string, aiDrafted?: boolean): Promise<OrderChangeResult | ApprovalResult> {
  return cancel(id, ORDERS_MODULE, reason, aiDrafted);
}

/** Everything the Payments page counts and lists, authorized like the queue. */
export async function loadPayments(): Promise<PaymentsResult> {
  await requireModule(PAYMENTS_MODULE);
  try {
    const now = new Date();
    return { ok: true, rows: await paymentRows(database(), now), now };
  } catch {
    return { ok: false, reason: "Payments are temporarily unavailable." };
  }
}

/**
 * Preparation uses the same readiness rule as the board; the storefront still owns the write. The packing race
 * (epic-crms#914): a Customer's cancel request that is waiting stops packing here, and the storefront checks again inside
 * its locked transaction, so a request that lands between the two is still caught. Either way the move rolls back with
 * "The Customer asked to cancel."
 */
export async function startPreparing(id: number): Promise<OrderChangeResult> {
  return act(id, async (order, staff) => {
    if (!readyToPrepare({ status: order.status, paymentMethod: order.payment_method })) {
      return { ok: false, reason: "Order is not ready to prepare or has already changed. Refresh it before trying again." };
    }
    const [waiting] = await database()`select 1 from public.order_cancel_requests where order_id = ${id} and status = 'waiting'`;
    if (waiting) return { ok: false, reason: CUSTOMER_ASKED_TO_CANCEL };
    const packed = await changeOrderStatus(id, { status: "preparing", staffId: staff.username, staffName: staff.name });
    return !packed.ok && /cancellation request is waiting/i.test(packed.reason) ? { ok: false, reason: CUSTOMER_ASKED_TO_CANCEL } : packed;
  }, FULFILMENT_MODULE, {
    action: "order.preparing", attempt: "start preparing", description: staff => `${staff.name} started preparing Order #${id}.`,
  });
}

/** A booking's audit values: the courier and link, never the rider's name, phone or plate. */
const bookingAudit = (booking: CourierBooking | undefined) => ({ courier: booking?.name ?? null, tracking_url: booking?.trackingUrl ?? null });

/** A Delivery Order needs its courier, https link and rider details; its storefront emails the link once. */
export async function dispatchOrder(id: number, courier?: CourierInput): Promise<OrderChangeResult> {
  let booking: CourierBooking | undefined;
  return act(id, async (order) => {
    if (order.status !== "preparing") {
      return { ok: false, reason: "Only a preparing Order can be dispatched; it may have already changed. Refresh it before trying again." };
    }
    const checked = checkBooking(courier);
    if (!checked.ok) return checked;
    booking = checked.booking;
    return changeOrderStatus(id, { status: "dispatched", courier: booking });
  }, FULFILMENT_MODULE, {
    attempt: "dispatch", action: "order.dispatched", description: staff => `${staff.name} dispatched Order #${id}${booking ? ` with ${booking.name}` : ""}.`,
    get metadata() { return { old: bookingAudit(undefined), new: bookingAudit(booking) }; },
  });
}

/**
 * Staff book a Lalamove rider and dispatch in one step. The storefront books from the Customer's pin and returns the share link,
 * which becomes the tracking link. Booking is an outside effect, so this is never optimistic; a repeat after a failed dispatch
 * reuses the same booking instead of booking a second rider.
 */
export async function bookLalamoveAndDispatch(id: number, riderNote?: string): Promise<OrderChangeResult & { priceInCentavos?: number; checkoutQuoteInCentavos?: number | null }> {
  let booking: LalamoveBooking | undefined;
  const note = typeof riderNote === "string" ? riderNote.replace(/\s+/g, " ").trim() : "";
  const result = await act(id, async (order, staff) => {
    if (note.length > RIDER_NOTE_MAX) return { ok: false, reason: `Keep the note to the rider to ${RIDER_NOTE_MAX} characters or fewer.` };
    if (/[<>]/.test(note)) return { ok: false, reason: "The note to the rider cannot contain angle brackets." };
    if (order.status !== "preparing") {
      return { ok: false, reason: "Only a preparing Order can be dispatched; it may have already changed. Refresh it before trying again." };
    }
    if (order.fulfillment_method !== "delivery") return { ok: false, reason: "A Pickup Order has no courier." };
    const booked = await bookStorefrontLalamove(id, { staffId: staff.username, staffName: staff.name }, note || undefined);
    if (!booked.ok) return booked;
    booking = booked.booking;
    return changeOrderStatus(id, { status: "dispatched", courier: { name: "Lalamove", ...(booking.shareLink ? { trackingUrl: booking.shareLink } : {}) } });
  }, FULFILMENT_MODULE, {
    attempt: "book Lalamove for", action: "order.dispatched",
    description: staff => `${staff.name} booked Lalamove and dispatched Order #${id}${booking ? ` (${pesos(booking.priceInCentavos)})` : ""}.`,
    get metadata() {
      return {
        old: bookingAudit(undefined), new: { courier: "Lalamove", tracking_url: booking?.shareLink ?? null },
        lalamove_order_id: booking?.lalamoveOrderId ?? null, lalamove_price_in_centavos: booking?.priceInCentavos ?? null,
        rider_note: note || null,
        checkout_quote_in_centavos: booking?.checkoutQuoteInCentavos ?? null,
      };
    },
  });
  return result.ok && booking ? { ...result, priceInCentavos: booking.priceInCentavos, checkoutQuoteInCentavos: booking.checkoutQuoteInCentavos } : result;
}

/** Staff add or fix the courier, link or rider details while the Order is still dispatched. Audited with the old and new values. */
export async function updateDispatchRecord(id: number, courier?: CourierInput): Promise<OrderChangeResult> {
  let before: DispatchRecord | null = null;
  let booking: CourierBooking | undefined;
  let riderChanged = false;
  return act(id, async (order, staff) => {
    if (order.status !== "dispatched") {
      return { ok: false, reason: "The booking can only be changed while the Order is dispatched; it may have already changed. Refresh it before trying again." };
    }
    const checked = checkBooking(courier);
    if (!checked.ok) return checked;
    // Staff and Managers do this work, so they may read the rider details to compare them.
    before = await loadDispatchRecord(database(), id, true);
    const next = checked.booking;
    const rider = (b: { riderName?: string; riderPlate?: string; riderPhone?: string } | null) => [b?.riderName, b?.riderPlate, b?.riderPhone].map(value => value ?? null);
    const old = before ? [before.rider?.name, before.rider?.plate, before.rider?.phone].map(value => value ?? null) : [null, null, null];
    riderChanged = JSON.stringify(old) !== JSON.stringify(rider(next));
    if (before && before.courier === next.name && (before.trackingUrl ?? undefined) === next.trackingUrl && !riderChanged) {
      return { ok: false, reason: "Nothing changed. Edit the courier, link or rider details first." };
    }
    booking = next;
    return changeOrderCourier(id, { courier: next, staffId: staff.username, staffName: staff.name });
  }, FULFILMENT_MODULE, {
    attempt: "change the dispatch details of", action: "order.dispatch_updated", description: staff => `${staff.name} changed the dispatch details of Order #${id}.`,
    get metadata() {
      return { old: bookingAudit(before ? { name: before.courier, trackingUrl: before.trackingUrl ?? undefined } : undefined), new: bookingAudit(booking), rider_details_changed: riderChanged };
    },
  });
}

const COD_AMOUNT_REASON = (total: number) => `The collected amount must equal the Order total of ${pesos(total)}. Enter that amount to record the payment.`;

/** A COD Order's completion carries the cash collected, and only the saved total is accepted; any other kind of Order records none. */
function codCollection(order: CurrentOrder, staff: Staff, collectedInCentavos: number | undefined): { ok: true; collection?: CodCollection } | { ok: false; reason: string } {
  if (order.payment_method !== "cash-on-delivery") return { ok: true };
  const total = order.total_in_centavos ?? order.subtotal_in_centavos + (order.delivery_fee_in_centavos ?? 0);
  if (collectedInCentavos !== total) return { ok: false, reason: COD_AMOUNT_REASON(total) };
  return { ok: true, collection: { amountInCentavos: total, staffId: staff.username, staffName: staff.name } };
}

/** The one audit event holds the transition, the amount, the time and the responsible Staff member. */
const collectionAudit = (collection: CodCollection | undefined, from: string, to: string) =>
  collection ? { cod_collected_in_centavos: collection.amountInCentavos, cod_collected_by: collection.staffName, cod_collected_at: new Date().toISOString(), from_status: from, to_status: to } : undefined;

const DELIVERY_LINK_REASON = "Paste the courier's delivery page as a web address starting with https://.";

/**
 * Marks a manually booked Order delivered with the courier's link as its proof (owner's decision, 2026-12-06): no photo
 * upload. The proof is the booking share link Staff gave at dispatch, so the dialog asks for none (owner's decision,
 * 2026-12-09); `proofUrl` is sent only for an old Order dispatched without a link. A Lalamove booking made in the app is marked delivered by Lalamove, and the storefront refuses it here.
 * The storefront records delivered_at, emails the Customer and starts its Feedback request timer.
 */
export async function deliverOrder(id: number, proofUrl?: string, collectedInCentavos?: number): Promise<OrderChangeResult> {
  let saved = false;
  return act(id, async (order, staff) => {
    if (order.status !== "dispatched") {
      return { ok: false, reason: "Only a dispatched Order can be delivered; it may have already changed. Refresh it before trying again." };
    }
    const typed = typeof proofUrl === "string" ? proofUrl.trim() : "";
    const link = typed || ((await loadDispatchRecord(database(), id, false))?.trackingUrl ?? "").trim();
    if (!link || linkProblem(link)) return { ok: false, reason: DELIVERY_LINK_REASON };
    const checked = codCollection(order, staff, collectedInCentavos);
    if (!checked.ok) return checked;
    const collection = checked.collection;
    const result = await changeOrderStatus(id, { status: "delivered", deliveryProofUrl: link, ...(collection && { codCollection: collection }) });
    if (result.ok) {
      saved = true;
      await auditOrder(id, staff, FULFILMENT_MODULE, "order.delivered",
        `${staff.name} marked Order #${id} delivered with the courier's delivery link${collection ? ` and recorded ${pesos(collection.amountInCentavos)} collected` : ""}.`,
        { ...collectionAudit(collection, "dispatched", "delivered"), proof_link: link });
    }
    return result;
  }, FULFILMENT_MODULE, { action: "order.delivered", attempt: "mark delivered", saved: () => saved });
}

/**
 * Staff record the cash handed over for a Cash on Delivery Order that Lalamove marked delivered (owner's decision, 2026-11-30).
 * Money: never optimistic, the button waits for the store. Only the saved total is accepted, and it is recorded once.
 */
export async function recordCodCash(id: number, collectedInCentavos: number): Promise<OrderChangeResult> {
  let saved = false;
  return act(id, async (order, staff) => {
    if (order.payment_method !== "cash-on-delivery") return { ok: false, reason: "Only a Cash on Delivery Order has cash to record." };
    if (!["delivered", "received"].includes(order.status)) return { ok: false, reason: "Record the cash once the Order is delivered. Refresh it before trying again." };
    const checked = codCollection(order, staff, collectedInCentavos);
    if (!checked.ok || !checked.collection) return checked.ok ? { ok: false, reason: "Only a Cash on Delivery Order has cash to record." } : checked;
    const collection = checked.collection;
    const result = await recordStorefrontCodCash(id, collection);
    if (!result.ok) return result;
    saved = true;
    if (!result.replayed) {
      await auditOrder(id, staff, FULFILMENT_MODULE, "order.cod_collected",
        `${staff.name} recorded ${pesos(collection.amountInCentavos)} collected on Order #${id}, delivered by Lalamove.`, collectionAudit(collection, order.status, order.status));
    }
    return { ok: true, order: { id, status: order.status, deliveryFeeInCentavos: order.delivery_fee_in_centavos } };
  }, FULFILMENT_MODULE, { action: "order.cod_collected", attempt: "record cash collected", saved: () => saved });
}

/** Public board read: Fulfilment access is proved on every request, like each move. */
export async function getFulfilmentBoard(): Promise<FulfilmentBoardResult> {
  await requireModule(FULFILMENT_MODULE);
  return loadFulfilmentBoard(database);
}

/** Settle uncertain delivery evidence from the recorded Order, never by replaying delivery. */
export async function reconcileDeliveryPhoto(id: number): Promise<{ ok: true } | { ok: false; reason: string }> {
  const staff = await requireModule(FULFILMENT_MODULE);
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Order number." };
  const refused = async (reason: string) => {
    await auditOrderDenied(id, staff, FULFILMENT_MODULE, "order.delivery_photo_reconciled", "keep the Delivery photo of", reason);
    return { ok: false as const, reason };
  };
  if (!canWork(staff)) return refused(READ_ONLY_REASON);
  try {
    const [order] = await database()<{ status: string; file_id: string | null }[]>`
      select status, to_jsonb(o)->>'delivery_photo_file_id' as file_id from public.orders o where id = ${id}`;
    if (!order || !["delivered", "received"].includes(order.status) || !order.file_id) {
      return refused("The Order has no confirmed Delivery photo. Refresh the Order before trying again.");
    }
    await gatewayFileStorage.promote(order.file_id);
    await auditOrder(id, staff, FULFILMENT_MODULE, "order.delivery_photo_reconciled", `${staff.name} kept the Delivery photo of Order #${id} permanently.`, { fileId: order.file_id });
    return { ok: true };
  } catch {
    return refused("The Delivery photo could not be made Permanent. Refresh the Order; do not repeat delivery.");
  }
}

/** Packing-slip data omits payment evidence and permits read-only Fulfilment roles. */
export async function loadPackingSlip(id: number) {
  const staff = await requireModule(FULFILMENT_MODULE);
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false as const, reason: "Invalid Order number." };
  const slip = await packingSlip(id);
  // A printed slip carries the Customer's name and address out of CREOMS: each one is its own event (#841).
  if (slip.ok) await recordAudit(gatewayAuditTrail, orderEvent(id, staff, FULFILMENT_MODULE, "order.packing_slip_downloaded",
    `${staff.name} printed the packing slip for Order #${id}.`, undefined, "success", `order:${id}:packing_slip:${randomUUID()}`));
  return slip;
}

async function packingSlip(id: number) {
  const result = await loadOrder(database, id);
  if (!result.ok) return { ok: false as const, reason: "Packing slip is temporarily unavailable." };
  if (!result.order) return { ok: false as const, reason: "Order was not found." };
  const { id: orderId, createdAt, customer, fulfillmentMethod, lines, address } = result.order;
  try {
    const [row] = await database()<{ staff_id: string | null; staff_name: string | null; at: string | null }[]>`
      select to_jsonb(o)->>'packed_by_id' as staff_id, to_jsonb(o)->>'packed_by_name' as staff_name,
        to_jsonb(o)->>'packed_at' as at from public.orders o where id = ${id}`;
    return { ok: true as const, slip: { id: orderId, createdAt, customer, fulfillmentMethod, lines,
      address,
      packedBy: row?.staff_id && row.staff_name && row.at ? { id: row.staff_id, name: row.staff_name, at: new Date(row.at) } : null,
    } };
  } catch { return { ok: false as const, reason: "Packing slip is temporarily unavailable." }; }
}

/**
 * Staff and Managers with the email's owning Module resend a Status email that failed after retries. It reaches
 * a Customer, so it waits for the server and is never optimistic. The storefront resends under the email's
 * stable id (reconciling first if Notification already accepted it), so a repeat never sends twice. Each Resend
 * is its own Audit Event (a fresh operation id) with the person's name; a refusal changes and audits nothing.
 */
export async function resendStatusEmail(id: number, kind: string, occurrence: string | null = null): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Order number." };
  if (!isStatusEmailKind(kind) || !isOccurrence(occurrence)) return { ok: false, reason: "Unknown email." };
  // The refund email is one per Return, so its occurrence must name that Return.
  if (kind === RETURN_REFUNDED_EMAIL && !(occurrence && /^[1-9]\d*$/.test(occurrence))) return { ok: false, reason: "Unknown email." };
  const staff = await requireModule(STATUS_EMAILS[kind].module);
  const module = STATUS_EMAILS[kind].module;
  const refused = async (reason: string): Promise<{ ok: false; reason: string }> => {
    await auditOrderDenied(id, staff, module, "order.email_resent", `resend the ${STATUS_EMAILS[kind].label} email for`, reason);
    return { ok: false, reason };
  };
  if (!canWork(staff)) return refused(READ_ONLY_REASON);
  try {
    const failed = await failedEmails(database(), id);
    if (!failed.some((email) => email.kind === kind && email.occurrence === occurrence)) return refused("That email is not marked as failed. Refresh the Order.");
  } catch {
    return refused("Order is temporarily unavailable.");
  }
  const result = await resendOrderEmail(id, { kind, occurrence }, { id: staff.id, name: staff.name });
  if (!result.ok) return refused(result.reason);
  await recordAudit(gatewayAuditTrail, {
    action: "order.email_resent", module: STATUS_EMAILS[kind].module, outcome: "success", actor: staffAuditActor(staff),
    target: { type: "order", id: String(id), display_name: `Order #${id}` },
    description: `${staff.name} resent the ${STATUS_EMAILS[kind].label} email for ${kind === RETURN_REFUNDED_EMAIL ? `Return #${occurrence} on ` : ""}Order #${id}.`,
    metadata: { kind, ...(occurrence ? { occurrence } : {}), reconciled: result.reconciled }, occurred_at: new Date().toISOString(), operationId: `order:${id}:email-resend:${randomUUID()}`,
  });
  revalidatePath(`/orders/${id}`);
  if (kind === RETURN_REFUNDED_EMAIL) revalidatePath(`/refund-requests/${occurrence}`);
  return { ok: true };
}
