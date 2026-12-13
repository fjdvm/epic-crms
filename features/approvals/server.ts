import { formatPesos } from "@/features/customer-profiles/format";
import { changeDispatchedCancellation } from "@/lib/storefront";
import { after } from "next/server";
import { crmsDatabase } from "@/lib/crms-db";
import { gatewayAuditTrail } from "@/lib/gateway";
import { portalGateway } from "@/features/notifications/portal-gateway";
import { shopRole } from "@/lib/portal/roles";
import { appUrl } from "@/lib/portal/config";
import { applyProductPrice } from "@/features/orders/product-content";
import { approvalEmailKind, emailApprovalNotice } from "./approval-emails";
import { approvalWorkflow, type ApprovalNotice, type ApprovalRequest } from "./workflow";
import { postStaffListChanged } from "@/features/live/staff-signal";

/** A Manager approved a Staff request for a shop price: the price is set under that Manager's name, then the request is done. */
async function settleProductPrice(request: ApprovalRequest) {
  const price = Number((request.payload as { price?: unknown }).price);
  const result = await applyProductPrice(crmsDatabase(), gatewayAuditTrail, { id: request.manager_id!, name: request.manager_name!, role: "CREOMS Manager" },
    { productId: Number(request.target_id), price });
  if (!result.ok) throw new Error(result.reason);
  await crmsDatabase()`update crms.approval_requests set status = 'completed', completed_at = now() where id = ${request.id} and status = 'approved'`;
  const { nudgeStorefront } = await import("@/features/management/storefront-nudge");
  await nudgeStorefront().catch((error: unknown) => console.error("The storefront could not be told about the price", error));
}

/**
 * A Manager approved cancelling or rejecting an Order: it is cancelled under the Manager's name, with Staff's reason for the
 * Customer, and the storefront refunds it when it was paid.
 */
const CANCEL_ACTIONS = new Set<string>(["order.cancel-paid", "order.cancel-unpaid", "order.reject"]);
async function settleCancel(request: ApprovalRequest) {
  const { changeOrderStatus } = await import("@/lib/storefront");
  const result = await changeOrderStatus(Number(request.target_id), { status: "cancelled", staffId: request.manager_id!, staffName: request.manager_name!,
    // Staff's reason for asking: the Customer is shown it on My orders and in the cancellation email.
    ...(request.reason?.trim() ? { reason: request.reason.trim() } : {}) });
  if (!result.ok) throw new Error(result.reason);
  await crmsDatabase()`update crms.approval_requests set status = 'completed', completed_at = now() where id = ${request.id} and status = 'approved'`;
}

/** Opens the Customer's "Cancellation in review" when Staff ask, and closes it when a Manager declines. */
async function mirrorCancelReview(request: ApprovalRequest, audience: "manager" | "ceo" | "requester") {
  const open = audience === "manager" && request.status === "waiting-manager";
  const close = audience === "requester" && request.status === "declined";
  if (!open && !close) return;
  const { changeCancelReview } = await import("@/lib/storefront");
  const result = await changeCancelReview(Number(request.target_id), open
    ? { action: "open", requestId: request.id, reason: request.reason }
    : { action: "close", requestId: request.id }).catch(() => ({ ok: false as const, reason: "Storefront unreachable." }));
  if (!result.ok) console.error(`The cancellation review of Order #${request.target_id} could not be ${open ? "shown" : "closed"}: ${result.reason}`);
}

/**
 * A Manager decided a Customer's To ship cancel request on Approvals: the storefront cancels (refunding a paid Order through
 * Xendit, named after the Manager) or declines it with the Manager's reason. A request the Customer withdrew meanwhile is left alone.
 */
async function settleCancelRequest(request: ApprovalRequest) {
  const [{ database }, { decideCancelRequest }] = await Promise.all([import("@/lib/db"), import("@/lib/storefront")]);
  const requestId = String((request.payload as { requestId?: unknown }).requestId ?? request.id);
  const [current] = await database()`select status from public.order_cancel_requests where id = ${requestId}`;
  if (current?.status === "waiting") {
    const [row] = await crmsDatabase()`select decline_reason from crms.approval_requests where id = ${request.id}`;
    const result = await decideCancelRequest(Number(request.target_id),
      request.status === "approved" ? { requestId, decision: "approved" } : { requestId, decision: "declined", reason: row?.decline_reason ?? "" },
      { id: request.manager_id!, name: request.manager_name! });
    if (!result.ok) throw new Error(result.reason);
  }
  if (request.status === "approved") await crmsDatabase()`update crms.approval_requests set status = 'completed', completed_at = now() where id = ${request.id} and status = 'approved'`;
}

/** Emails every Manager-level person holding Orders about a Customer's waiting cancel request, once per person. */
async function emailManagers(request: ApprovalRequest, people: { id: string; email?: string; role?: string; modules: string[] }[]) {
  if (request.status !== "waiting-manager") return;
  const { sendAppEmail } = await import("@/lib/gateway");
  const amount = Number(request.amount_in_centavos);
  const paid = amount > 0 ? ` They paid ${formatPesos(amount)}, which is refunded through Xendit if you approve.` : "";
  for (const person of people) {
    if (!person.email || !person.modules.includes(request.module) || shopRole(person.role ?? "") !== "manager") continue;
    await sendAppEmail({
      to: person.email,
      title: `Order #${request.target_id}: the Customer asked to cancel`,
      body: `${request.requester_name} asked to cancel Order #${request.target_id}: ${request.reason}.${paid} Packing and shipping are paused until a Manager approves or declines.`,
      button: { label: "Review on Approvals", link: `${appUrl()}/approvals` },
      idempotencyKey: `cancel-request:${request.id}:manager-email:${person.id}`,
    });
  }
}

export function approvals() {
  const deliver: ApprovalNotice = async ({ request, audience, text, key }) => {
    if (audience === "requester" && request.action === "order.cancel-after-dispatch" && ["approved", "declined"].includes(request.status)) {
      const [row] = await crmsDatabase()`select decline_reason from crms.approval_requests where id = ${request.id}`;
      const result = await changeDispatchedCancellation(Number(request.target_id), { action: "decide", requestId: request.id,
        decision: request.status as "approved" | "declined", reason: row?.decline_reason ?? "Manager approved cancellation" },
        { id: request.manager_id!, name: request.manager_name! });
      if (!result.ok) throw new Error(result.reason);
      // The booking could not be cancelled before pickup (epic-crms#914): the approving Manager is told why, once.
      if (result.courierCancel?.outcome === "refused" && result.courierCancel.reason) {
        await portalGateway().send({ key: `${key}:courier-cancel:${request.manager_id}`, userId: request.manager_id!,
          text: `Order #${request.target_id}: ${result.courierCancel.reason}`, link: `${appUrl()}/orders/${request.target_id}` });
      }
    }
    if (audience === "requester" && request.action === "product.price" && request.status === "approved") await settleProductPrice(request);
    if (audience === "requester" && request.action === "order.cancel-request" && ["approved", "declined"].includes(request.status)) await settleCancelRequest(request);
    if (audience === "requester" && CANCEL_ACTIONS.has(request.action) && request.status === "approved") await settleCancel(request);
    // The Customer sees a Staff request to cancel as "Cancellation in review" until a Manager decides (owner's request,
    // 2026-12-13). Showing it never blocks the notice: the request and its approval stand either way.
    if (CANCEL_ACTIONS.has(request.action)) await mirrorCancelReview(request, audience);
    if (audience === "requester" && request.requester_id.startsWith("customer:")) return;
    const portal = portalGateway();
    const people = await portal.recipients();
    if (people.some(person => person.modules.includes(request.module) && typeof person.role !== "string")) {
      throw new Error("Portal approval recipients must include their Role");
    }
    const recipients = people.filter(person => person.modules.includes(request.module) &&
      (audience === "requester" ? person.id === request.requester_id : shopRole(person.role ?? "") === audience));
    if (!recipients.length) throw new Error("No eligible approval recipient is available");
    const kind = approvalEmailKind(key, audience);
    // Owner's decision, 2026-12-06: Managers are emailed about a Customer's cancel request as well as notified in the Portal.
    if (audience === "manager" && request.action === "order.cancel-request" && kind === "requested") await emailManagers(request, recipients);
    for (const person of recipients) {
      if (!person.modules.includes(request.module)) continue;
      if (audience === "requester" ? person.id !== request.requester_id : shopRole(person.role ?? "") !== audience) continue;
      await portal.send({ key: `${key}:${person.id}`, userId: person.id, text, link: `${appUrl()}/${request.action === "order.cancel-request" ? "approvals" : request.action === "product.price" ? "orders/stock" : request.module === "Fulfilment" ? "fulfilment" : request.action.startsWith("order.") ? "fulfilment" : request.action.startsWith("payment.") ? "payments" : "returns"}` });
    }
    // #918: every other request, a request still waiting, and the decision for the Staff member who asked are emailed to
    // the same people as the Portal copy, after it, one email per notice and person.
    if (!(audience === "manager" && request.action === "order.cancel-request" && kind === "requested")) {
      const { sendAppEmail } = await import("@/lib/gateway");
      await emailApprovalNotice(crmsDatabase(), sendAppEmail, { request, kind, key, people: recipients, appUrl: appUrl() });
    }
  };
  // Every delivered notice is a step of an approval (asked, decided): every open CREOMS tab rereads, so none offers it again.
  return approvalWorkflow(crmsDatabase(), gatewayAuditTrail, async (notice) => {
    await deliver(notice);
    // Notices are delivered after the response already, so the signal is posted here rather than scheduled.
    await postStaffListChanged("orders").catch(error => console.error("Staff orders signal could not be sent", error));
  }, after);
}
