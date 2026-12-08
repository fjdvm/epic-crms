"use server";

import { approvals } from "@/features/approvals/server";
import type { ApprovalOptions, ApprovalResult } from "@/features/approvals/workflow";
import { canWork, READ_ONLY_REASON, shopRole } from "@/lib/portal/roles";
import { revalidatePath } from "next/cache";
import { changeReturnStatus, reopenStorefrontReturn, changeStorefrontRefundDestination, extendStorefrontRefundWindow, inspectStorefrontReturn, type ReturnInspectionResult, type ReturnChangeResult, type ReturnStatusUpdate, type ReturnDecision } from "@/lib/storefront";
import { recordAudit, staffAuditActor } from "@/lib/audit-trail";
import type { Staff } from "@/lib/portal/client";
import { auditReturnsDenied, auditReturnsDurable } from "./returns-audit";
import { gatewayAuditTrail, gatewayFileStorage } from "@/lib/gateway";
import { recordUpload } from "@/features/files/server";
import type { ReturnResolution } from "./returns";
import { database } from "@/lib/db";
import { RETURNS_MODULE } from "@/lib/portal/config";
import { requireModule } from "@/lib/portal/staff";
import { checkDestination, describeMasked, destinationDigest, maskDestination, mayChangeDestination, readDestination, sameDestination, type DestinationInput, type MaskedRefundDestination, type RefundDestination } from "./refund-destination";
import { formatPesos } from "@/features/customer-profiles/format";
import { checkRefund } from "./refund-rules";
import { crmsDatabase } from "@/lib/crms-db";
import { loadRefundCorrections, loadRefundDraft } from "./refund-draft";
import { refundProofRow } from "./refund-proof-reader";
import { reviewRefundProof, type RefundDraft } from "./refund-review";
import { refundMethodLabel, TRANSFER_VERIFIED } from "./refund-record";
import type { ProofCorrection } from "@/features/orders/proof-read";
import { refundFacts } from "./refund-facts";
import { randomUUID } from "node:crypto";
import { LOT_CHECK_ACTOR_ID, loadReturns, loadReturnDetail, loadReturnStats, type ReturnQuery } from "./returns";
import { reason as reasonField } from "@/lib/validation/fields";
import { parseInput } from "@/lib/validation/result";

/** Reasons the Customer or a Manager reads: plain text, up to 1,000 characters, lines allowed. */
const typedReason = (emptyMessage: string, label = "reason") => reasonField({ label, max: 1000, multiline: true, emptyMessage });
const DECLINE_REASON = typedReason("Enter a reason for declining the Return.");
const EXTEND_REASON = typedReason("Enter a reason for extending the window.");
const DESTINATION_REASON = typedReason("Enter a reason for changing the destination.");

/** Each endpoint proves Returns access itself, before opening a database connection. */
export async function getReturns(query: ReturnQuery = {}) {
  await requireModule(RETURNS_MODULE);
  return loadReturns(database, query);
}
export async function getReturnStats() {
  await requireModule(RETURNS_MODULE);
  return loadReturnStats(database);
}
export async function getReturnDetail(id: number) {
  await requireModule(RETURNS_MODULE);
  return loadReturnDetail(database, id);
}

const DECISION_EVENTS = { approved: "return.approved", declined: "return.declined", "goods received": "return.goods_received", refunded: "return.refund_approved" } as const;
const DECISION_WORDS = { approved: "approve", declined: "decline", "goods received": "mark goods received on", refunded: "mark as refunded" } as const;
/** A saved step whose follow-up failed is not a refusal; a request waiting for a Manager is the approval workflow's own event. */
const isRefusal = (result: { ok: boolean; reason?: string; approvalId?: string }) => !result.ok && !result.approvalId && !/could not be made Permanent/.test(result.reason ?? "");

/** Identity comes only from the Portal; CREOMS only reads the storefront-owned tables. Every refusal is an Audit Event (#747). */
/** The status of this Return's refund through Xendit, or null when it has none (or the storefront table is not readable). */
async function xenditRefundOf(id: number): Promise<string | null> {
  try {
    const [table] = await database()<{ present: boolean }[]>`select to_regclass('public.order_refunds') is not null as present`;
    if (!table?.present) return null;
    const [row] = await database()<{ status: string }[]>`select status from public.order_refunds where source = 'return' and source_id = ${String(id)}`;
    return row?.status ?? null;
  } catch (error) {
    console.error("The Return's Xendit refund could not be read", error);
    return null;
  }
}

async function decide(id: number, decision: ReturnDecision, form?: FormData, options: ApprovalOptions = {}): Promise<ReturnChangeResult | ApprovalResult> {
  const staff = await requireModule(RETURNS_MODULE);
  const result = await decideChecked(staff, id, decision, form, options);
  const status = decision?.status;
  if (isRefusal(result as { ok: boolean; reason?: string; approvalId?: string }) && Number.isSafeInteger(id) && id >= 1 && status in DECISION_EVENTS) {
    await auditReturnsDenied({ type: "return", id }, staff, DECISION_EVENTS[status], `${DECISION_WORDS[status]}`, (result as { reason: string }).reason);
  }
  return result;
}

async function decideChecked(staff: Staff, id: number, decision: ReturnDecision, form?: FormData, options: ApprovalOptions = {}): Promise<ReturnChangeResult | ApprovalResult> {
  if (!canWork(staff)) return { ok: false, reason: "Your Role can only view shop work." };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  if (decision.status === "approved" && typeof decision.goodsRequired !== "boolean") {
    return { ok: false, reason: "Say whether the goods must come back." };
  }
  if (decision.status === "declined") {
    const why = parseInput(DECLINE_REASON, decision.declineReason);
    if (!why.ok) return { ok: false, reason: why.reason };
    decision = { ...decision, declineReason: why.data };
  }
  // Returns are refund-only (owner's decision, 2026-12-06): a Customer who wants a new item orders again.
  if (decision.status === "approved" && decision.finalResolution !== undefined && decision.finalResolution !== "refund") {
    return { ok: false, reason: "Returns are refunded only; a Customer who wants a new item places a new Order." };
  }
  let result: ReturnChangeResult;
  let orderId: number;
  try {
    const [current] = await database()<{ status: string; goods_required: boolean | null; order_id: number; preferred_resolution: ReturnResolution; final_resolution: ReturnResolution | null }[]>`
      select status, goods_required, order_id, preferred_resolution, final_resolution from public.order_returns where id = ${id}`;
    if (!current) return { ok: false, reason: "Return was not found." };
    orderId = current.order_id;
    const allowed = decision.status === "approved" || decision.status === "declined"
      ? current.status === "requested"
      : decision.status === "goods received"
        ? current.status === "approved" && current.goods_required === true
        : (current.status === "goods received" || (current.status === "approved" && current.goods_required === false)) &&
          current.final_resolution === "refund";
    if (!allowed) return { ok: false, reason: "Return already changed or is not ready for this step; refresh it before trying again." };
    if (decision.status === "refunded" && current.goods_required === true) {
      const [pending] = await database()`select count(*)::int as count from public.order_return_items where return_id = ${id}
        and coalesce(to_jsonb(order_return_items)->>'condition', '') = ''`;
      const [lines] = await database()`select count(*)::int as count from public.order_return_items where return_id = ${id}`;
      if (lines.count > 0 && pending.count > 0) return { ok: false, reason: "Inspect the returned items first." };
    }
    // Staff never type a destination at refund time: the money goes where the Customer confirmed, and only a Manager changes that.
    if (decision.status === "refunded" && form instanceof FormData && [...form.keys()].some(key => /destination|account|bank|number|method/i.test(key))) {
      return { ok: false, reason: "The refund goes to the destination the Customer confirmed. It cannot be changed here; a Manager changes it first." };
    }
    let deliveryFeeReason: string | undefined;
    let refundItems = 0;
    let refundFee = 0;
    let draft: RefundDraft | null = null;
    let corrections: ProofCorrection[] = [];
    if (decision.status === "refunded") {
      // A refund through Xendit already on its way (or sent) must never be paid again by hand.
      const sent = await xenditRefundOf(id);
      if (sent && sent !== "failed") return { ok: false, reason: "This Return's refund is already going through Xendit. Follow it in Transactions." };
      const facts = await refundFacts(id, orderId);
      if (!facts) return { ok: false, reason: "Return was not found." };
      // The proof and details were saved first (#615), so the Proof reader's findings could be checked before this step.
      // Asking for approval needs none of it; carrying the refund out needs all of it (checked in `execute`).
      draft = await loadRefundDraft(crmsDatabase(), id);
      deliveryFeeReason = draft?.deliveryFeeReason ?? undefined;
      const checked = checkRefund({ ...facts, deliveryFeeReason });
      if (!checked.ok) return { ok: false, reason: checked.error };
      refundItems = facts.itemsInCentavos;
      refundFee = checked.deliveryFeeInCentavos;
    }
    // An old Return may prefer a replacement; it is refunded all the same.
    if (decision.status === "approved") decision = { ...decision, finalResolution: "refund" };
    const execute = async (): Promise<ReturnChangeResult> => {
    if (decision.status === "refunded") {
      if (!draft) return { ok: false, reason: "Save the refund proof and details first, then check the Proof reader's findings." };
      if (draft.expectedInCentavos !== refundItems + refundFee || draft.amountInCentavos !== draft.expectedInCentavos) {
        return { ok: false, reason: "The refund amount changed after the proof was saved. Save the refund proof again." };
      }
      if (!(form instanceof FormData) || form.get(TRANSFER_VERIFIED) !== "true") {
        return { ok: false, reason: "Verify the real transfer with the payment provider, then confirm that you did." };
      }
      const row = await refundProofRow(crmsDatabase(), draft.fileId);
      corrections = await loadRefundCorrections(crmsDatabase(), draft.fileId);
      const review = reviewRefundProof(row ? { status: row.status === "none" ? "pending" : row.status, findings: row.findings } : null, corrections, draft.savedAt);
      if (review.reading) return { ok: false, reason: "The Proof reader is still checking the refund proof. Wait for its findings." };
      if (review.unresolved.length > 0) return { ok: false, reason: `Correct or proceed past the flagged details first: ${review.unresolved.join(", ")}.` };
      // The proof is already stored and linked to this Return; the details are the ones Staff saved and the findings were checked against.
      decision = { status: "refunded", refundProofFileId: draft.fileId, ...(deliveryFeeReason ? { deliveryFeeReason } : {}),
        refundAmountInCentavos: draft.amountInCentavos, refundPaidMethod: draft.method, refundedOn: draft.refundedOn, refundReference: draft.reference };
    }
    // Rebuild the payload so browser-supplied identity, time and unrelated fields never travel.
    const actor = { staffId: staff.username, staffName: staff.name };
    const update: ReturnStatusUpdate = decision.status === "approved"
      ? { ...actor, status: "approved", goodsRequired: decision.goodsRequired, finalResolution: "refund" }
      : decision.status === "declined"
        ? { ...actor, status: "declined", declineReason: decision.declineReason.trim() }
        : decision.status === "refunded"
          ? { ...actor, status: "refunded", refundProofFileId: decision.refundProofFileId, ...(decision.deliveryFeeReason ? { deliveryFeeReason: decision.deliveryFeeReason } : {}),
            refundAmountInCentavos: decision.refundAmountInCentavos, refundPaidMethod: decision.refundPaidMethod, refundedOn: decision.refundedOn, refundReference: decision.refundReference }
          : { ...actor, status: "goods received" };
    result = await changeReturnStatus(id, update);
    if (result.ok) {
      // A refund is only recorded once it was approved and carried out with proof, so it is audited as `return.refund_approved`.
      const action = update.status === "refunded" ? "return.refund_approved" : `return.${update.status.replaceAll(" ", "_")}`;
      const record = update.status === "refunded" ? (event: Parameters<typeof recordAudit>[1]) => auditReturnsDurable({ type: "return", id }, staff, event.action, event.description, event.metadata, event.operationId) : (event: Parameters<typeof recordAudit>[1]) => recordAudit(gatewayAuditTrail, event);
      await record({
        action, module: RETURNS_MODULE, outcome: "success", actor: staffAuditActor(staff),
        target: { type: "return", id: String(id), display_name: `RMA-${id}` },
        description: update.status === "refunded"
          ? `${staff.name} marked Return RMA-${id} (Order #${orderId}) refunded: items ${formatPesos(refundItems)}, Delivery fee ${update.deliveryFeeReason ? `${formatPesos(refundFee)} (${update.deliveryFeeReason})` : "not included"}; ${formatPesos(update.refundAmountInCentavos)} sent by ${refundMethodLabel(update.refundPaidMethod)} on ${update.refundedOn}.`
          : `${staff.name} marked Return RMA-${id} (Order #${orderId}) ${update.status}.`,
        occurred_at: new Date().toISOString(), operationId: `return:${id}:${action}`,
        ...(update.status === "refunded" ? { metadata: { amountInCentavos: update.refundAmountInCentavos, method: update.refundPaidMethod, refundedOn: update.refundedOn, itemsInCentavos: refundItems, deliveryFeeIncluded: Boolean(update.deliveryFeeReason), deliveryFeeInCentavos: refundFee, transferVerified: true, ...(update.deliveryFeeReason ? { deliveryFeeReason: update.deliveryFeeReason } : {}),
          proofChanges: corrections.map(c => ({ kind: c.kind, field: c.field, reason: c.reason, by: c.by, originalValue: c.originalValue, originalFinding: c.originalFinding, ...(c.kind === "correction" ? { correctedValue: c.value } : {}) })) } } : {}),
      });
    }
    if (result.ok && update.status === "refunded") {
      try {
        await gatewayFileStorage.promote(update.refundProofFileId);
      } catch {
        return { ok: false, reason: "The Return was marked refunded, but its refund proof could not be made Permanent. Refresh the Return; do not repeat the refund." };
      }
    }
    return result;
    };
    if (decision.status === "goods received") {
      result = await execute();
    } else {
      // The items alone determine the Approval limit; the Delivery fee never counts toward it.
      const [amount] = await database()`select coalesce(sum(quantity::bigint * price_in_centavos), 0)::text as selling
        from public.order_return_items where return_id = ${id}`;
      const action = decision.status === "approved" ? "return.approve" : decision.status === "declined" ? "return.decline"
        : "return.refund";
      const approved = await approvals().run(staff, { module: RETURNS_MODULE, action, targetId: String(id),
        payload: decision.status === "refunded" ? { status: "refunded", ...(deliveryFeeReason ? { deliveryFee: true } : {}) } : { ...decision }, amountInCentavos: Number(amount.selling) }, options, execute);
      if (!approved.ok) return approved;
      result = approved;
    }
  } catch {
    return { ok: false, reason: "Return is temporarily unavailable." };
  }
  if (result.ok && (decision.status === "approved" || decision.status === "declined")) {
    // The Manager picked the outcome, so the Staff request asking them to decide this Return is done.
    const outcome = decision.status === "declined" ? "Rejected" : "Refund";
    await approvals().closeRequests(staff, RETURNS_MODULE, "return.decide", String(id), `${outcome} for RMA-${id}`)
      .catch((error) => console.error(`The decide request for RMA-${id} could not be closed`, error));
  }
  if (result.ok) {
    revalidatePath("/(app)/refund-requests", "layout");
    revalidatePath(`/orders/${orderId}`);
    revalidatePath("/(app)/customer-profiles", "layout");
  }
  return result;
}

export async function approveReturn(id: number, goodsRequired = false, finalResolution?: ReturnResolution, options: ApprovalOptions = {}): Promise<ReturnChangeResult | ApprovalResult> {
  return decide(id, { status: "approved", goodsRequired, finalResolution }, undefined, options);
}

export async function declineReturn(id: number, reason: string, options: ApprovalOptions = {}): Promise<ReturnChangeResult | ApprovalResult> {
  return decide(id, { status: "declined", declineReason: reason }, undefined, options);
}

export type ReturnOutcome = "reject" | "refund";

/**
 * A Manager picks one outcome for a Requested Return: reject it with a reason the Customer sees, or refund it through
 * Xendit. There is no replacement (owner's decision, 2026-12-06): a Customer who wants a new item orders again.
 * Staff cannot decide; they use `requestReturnDecision`.
 */
export async function decideReturn(id: number, choice: { outcome: ReturnOutcome; goodsRequired?: boolean; reason?: string }): Promise<ReturnChangeResult | ApprovalResult> {
  const staff = await requireModule(RETURNS_MODULE);
  const role = shopRole(staff.role);
  const refused = async <T extends { ok: false; reason: string }>(refusal: T): Promise<T> => {
    if (Number.isSafeInteger(id) && id >= 1) await auditReturnsDenied({ type: "return", id }, staff, "return.decided", "decide", refusal.reason);
    return refusal;
  };
  if (role === "staff") return refused({ ok: false, reason: "A Manager decides Returns. Use Request approval · decide return." });
  if (role !== "manager") return refused({ ok: false, reason: READ_ONLY_REASON });
  const outcome = choice?.outcome;
  if (outcome === "reject") return declineReturn(id, typeof choice.reason === "string" ? choice.reason : "");
  if (outcome !== "refund") return refused({ ok: false, reason: "Choose reject or refund. Replacements are not offered; the Customer can place a new Order." });
  if (typeof choice.goodsRequired !== "boolean") return refused({ ok: false, reason: "Say whether the goods must come back." });
  return approveReturn(id, choice.goodsRequired, "refund");
}

/**
 * Staff check a Requested Return (made inside the window, and whether the photo supports the reason) and ask a Manager to
 * decide it. The window is worked out here from the storefront's times, never taken from the browser. Never optimistic.
 */
/** The shop's QA check (policy, 2026-11-30): is the label readable, and is it a product fault or courier damage. */
export type QaCheck = { batchCodeMatches: boolean; expiryMatches: boolean; cause: "product-fault" | "courier-damage" };

export async function requestReturnDecision(id: number, check: { photoSupportsReason: boolean; note: string } & Partial<QaCheck>): Promise<{ ok: true; approvalId: string } | { ok: false; reason: string }> {
  const staff = await requireModule(RETURNS_MODULE);
  if (shopRole(staff.role) !== "staff") return { ok: false, reason: shopRole(staff.role) === "manager" ? "Managers decide the Return directly." : READ_ONLY_REASON };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  if (typeof check?.photoSupportsReason !== "boolean") return { ok: false, reason: "Say whether the photo supports the reason." };
  const qa = check.cause === undefined ? null : check;
  if (qa && (typeof qa.batchCodeMatches !== "boolean" || typeof qa.expiryMatches !== "boolean" || !["product-fault", "courier-damage"].includes(qa.cause!))) {
    return { ok: false, reason: "Check the batch code and expiry date, and say whether it is a product fault or courier damage." };
  }
  const typed = parseInput(reasonField({ label: "note", max: 1000, multiline: true,
    emptyMessage: "Enter a note for the Manager.", tooLongMessage: "Keep the note to 1,000 characters." }), check.note);
  if (!typed.ok) return { ok: false, reason: typed.reason };
  const note = typed.data;
  try {
    const [current] = await database()<{ status: string; in_window: boolean | null }[]>`
      select r.status, r.requested_at < o.delivered_at + (case when to_jsonb(o)->>'refund_window_extended_at' is null then 24 else 48 end) * interval '1 hour' as in_window
      from public.order_returns r join public.orders o on o.id = r.order_id where r.id = ${id}`;
    if (!current) return { ok: false, reason: "Return was not found." };
    if (current.status !== "requested") return { ok: false, reason: "Return already changed; refresh it before trying again." };
    const requests = await approvals().list(staff, RETURNS_MODULE);
    if (requests.some((r) => r.action === "return.decide" && r.target_id === String(id) && r.status === "waiting-manager")) {
      return { ok: false, reason: "A Manager was already asked to decide this Return." };
    }
    const [amount] = await database()`select coalesce(sum(quantity::bigint * price_in_centavos), 0)::text as selling
      from public.order_return_items where return_id = ${id}`;
    const result = await approvals().run(staff, { module: RETURNS_MODULE, action: "return.decide", targetId: String(id),
      payload: { inWindow: current.in_window === true, photoSupportsReason: check.photoSupportsReason,
        ...(qa ? { batchCodeMatches: qa.batchCodeMatches, expiryMatches: qa.expiryMatches, cause: qa.cause } : {}) }, amountInCentavos: Number(amount.selling) },
      { reason: note }, async () => ({ ok: false as const, reason: "A Manager decides Returns." }));
    if (result.ok || !("approvalId" in result) || !result.approvalId) return { ok: false, reason: result.reason };
    revalidatePath("/(app)/refund-requests", "layout");
    revalidatePath("/approvals");
    return { ok: true, approvalId: result.approvalId };
  } catch {
    return { ok: false, reason: "Return is temporarily unavailable." };
  }
}

/** A note for the Manager, or the Manager's own note on a reopen: plain text up to 1,000 characters. */
const REVIEW_NOTE = reasonField({ label: "note", max: 1000, multiline: true,
  emptyMessage: "Enter a note for the Manager.", tooLongMessage: "Keep the note to 1,000 characters." });

/** Whether this Return is rejected and its latest rejection was the Lot check's: the one rejection that can be reopened. */
async function lotCheckRejection(id: number): Promise<"missing" | "lot-check" | "other"> {
  const [row] = await database()<{ status: string; actor_type: string | null; actor_id: string | null }[]>`
    select r.status, h.actor_type, h.actor_id from public.order_returns r
    left join lateral (select actor_type, actor_id from public.order_return_history where return_id = r.id and status = 'declined'
      order by occurred_at desc, id desc limit 1) h on true
    where r.id = ${id}`;
  if (!row) return "missing";
  return row.status === "declined" && row.actor_type === "system" && row.actor_id === LOT_CHECK_ACTOR_ID ? "lot-check" : "other";
}
const NOT_LOT_CHECK = "Only a Return the Lot check rejected can be sent for review. A Manager's rejection is final.";
const waitingReopen = async (staff: Staff, id: number) => (await approvals().list(staff, RETURNS_MODULE))
  .find((r) => r.action === "return.reopen" && r.target_id === String(id) && r.status === "waiting-manager");

/**
 * Staff ask a Manager to review a Return the Lot check rejected, with a note (2026-12-08). It waits in Approvals; the
 * Manager reopens it on the Return or keeps it rejected. Never optimistic: a Manager decides.
 */
export async function requestLotCheckReview(id: number, note: string): Promise<{ ok: true; approvalId: string } | { ok: false; reason: string }> {
  const staff = await requireModule(RETURNS_MODULE);
  const role = shopRole(staff.role);
  if (role !== "staff") return { ok: false, reason: role === "manager" ? "Managers reopen the Return directly." : READ_ONLY_REASON };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  const typed = parseInput(REVIEW_NOTE, note);
  if (!typed.ok) return { ok: false, reason: typed.reason };
  try {
    const state = await lotCheckRejection(id);
    if (state === "missing") return { ok: false, reason: "Return was not found." };
    if (state !== "lot-check") return { ok: false, reason: NOT_LOT_CHECK };
    if (await waitingReopen(staff, id)) return { ok: false, reason: "A Manager was already asked to review this Return." };
    const [amount] = await database()`select coalesce(sum(quantity::bigint * price_in_centavos), 0)::text as selling
      from public.order_return_items where return_id = ${id}`;
    const result = await approvals().run(staff, { module: RETURNS_MODULE, action: "return.reopen", targetId: String(id), payload: {},
      amountInCentavos: Number(amount.selling) }, { reason: typed.data }, async () => ({ ok: false as const, reason: "A Manager reopens the Return." }));
    if (result.ok || !("approvalId" in result) || !result.approvalId) return { ok: false, reason: result.reason };
    revalidatePath("/(app)/refund-requests", "layout");
    revalidatePath("/approvals");
    return { ok: true, approvalId: result.approvalId };
  } catch {
    return { ok: false, reason: "Return is temporarily unavailable." };
  }
}

/**
 * A Manager reopens a Return the Lot check rejected: it goes back to Pending Review with their note, the Customer is told it
 * is being reviewed again, and a waiting Staff request is done. The Manager then decides it as usual. Never optimistic.
 */
export async function reopenReturn(id: number, note: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const staff = await requireModule(RETURNS_MODULE);
  const role = shopRole(staff.role);
  const refused = async (reason: string) => {
    if (Number.isSafeInteger(id) && id >= 1) await auditReturnsDenied({ type: "return", id }, staff, "return.reopened", "reopen", reason);
    return { ok: false as const, reason };
  };
  if (role === "staff") return refused("A Manager reopens a Return. Use Request Manager review.");
  if (role !== "manager") return refused(READ_ONLY_REASON);
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  const typed = parseInput(REVIEW_NOTE, note);
  if (!typed.ok) return { ok: false, reason: typed.reason };
  let orderId: number;
  try {
    const state = await lotCheckRejection(id);
    if (state === "missing") return { ok: false, reason: "Return was not found." };
    if (state !== "lot-check") return refused(NOT_LOT_CHECK);
    const [row] = await database()<{ order_id: number }[]>`select order_id from public.order_returns where id = ${id}`;
    orderId = row.order_id;
  } catch {
    return { ok: false, reason: "Return is temporarily unavailable." };
  }
  const result = await reopenStorefrontReturn(id, { staffId: staff.username, staffName: staff.name, reopenNote: typed.data });
  if (!result.ok) return refused(result.reason);
  await recordAudit(gatewayAuditTrail, {
    action: "return.reopened", module: RETURNS_MODULE, outcome: "success", actor: staffAuditActor(staff),
    target: { type: "return", id: String(id), display_name: `RMA-${id}` },
    description: `${staff.name} reopened Return RMA-${id} (Order #${orderId}) for review after the Lot check rejected it: ${typed.data}`,
    metadata: { note: typed.data }, occurred_at: new Date().toISOString(), operationId: `return:${id}:reopened:${randomUUID()}`,
  });
  await approvals().closeRequests(staff, RETURNS_MODULE, "return.reopen", String(id), `Reopened RMA-${id} for review`)
    .catch((error) => console.error(`The review request for RMA-${id} could not be closed`, error));
  revalidatePath("/(app)/refund-requests", "layout");
  revalidatePath("/approvals");
  revalidatePath(`/orders/${orderId}`);
  return { ok: true };
}

/** A Manager keeps a Lot-check rejection: the waiting Staff request is declined with their reason; the Return is unchanged. */
export async function keepReturnRejected(id: number, reason: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const staff = await requireModule(RETURNS_MODULE);
  if (shopRole(staff.role) !== "manager") return { ok: false, reason: shopRole(staff.role) === "staff" ? "A Manager decides this request." : READ_ONLY_REASON };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  try {
    const request = await waitingReopen(staff, id);
    if (!request) return { ok: false, reason: "No review request is waiting for this Return; refresh it." };
    const result = await approvals().decide(staff, RETURNS_MODULE, request.id, "decline", typeof reason === "string" ? reason : "");
    if (!result.ok) return { ok: false, reason: result.reason };
  } catch {
    return { ok: false, reason: "Return is temporarily unavailable." };
  }
  revalidatePath("/(app)/refund-requests", "layout");
  revalidatePath("/approvals");
  return { ok: true };
}

export async function markReturnGoodsReceived(id: number): Promise<ReturnChangeResult | ApprovalResult> {
  return decide(id, { status: "goods received" });
}

export async function markReturnRefunded(id: number, form?: FormData, options: ApprovalOptions = {}): Promise<ReturnChangeResult | ApprovalResult> {
  // Only a confirmed, signed upload reference may supply the proof File id.
  return decide(id, { status: "refunded", refundProofFileId: "", refundAmountInCentavos: 0, refundPaidMethod: "", refundedOn: "", refundReference: "" }, form, options);
}

/** Settle uncertain proof from the recorded Return without repeating the refund decision. */
export async function reconcileRefundProof(id: number): Promise<{ ok: true } | { ok: false; reason: string }> {
  const staff = await requireModule(RETURNS_MODULE);
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  const refused = async (reason: string) => {
    await auditReturnsDenied({ type: "return", id }, staff, "return.refund_proof_reconciled", "keep the refund proof of", reason);
    return { ok: false as const, reason };
  };
  if (!canWork(staff)) return refused("Your Role can only view shop work.");
  try {
    const [record] = await database()<{ status: string; refund_proof_file_id: string | null }[]>`
      select status, refund_proof_file_id from public.order_returns where id = ${id}`;
    if (!record || record.status !== "refunded" || !record.refund_proof_file_id) {
      return refused("The Return has no confirmed refund proof. Refresh the Return before trying again.");
    }
    await gatewayFileStorage.promote(record.refund_proof_file_id);
    await recordAudit(gatewayAuditTrail, {
      action: "return.refund_proof_reconciled", module: RETURNS_MODULE, outcome: "success", actor: staffAuditActor(staff),
      target: { type: "return", id: String(id), display_name: `RMA-${id}` },
      description: `${staff.name} kept the refund proof of Return RMA-${id} permanently.`, occurred_at: new Date().toISOString(),
      metadata: { fileId: record.refund_proof_file_id }, operationId: `return:${id}:refund_proof_reconciled:${record.refund_proof_file_id}`,
    });
    return { ok: true };
  } catch {
    return refused("The refund proof could not be made Permanent. Refresh the Return; do not repeat the refund.");
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/**
 * Staff inspect a Return's goods item by item: each whole line item is sellable (the storefront adds it back to IMS stock)
 * or damaged (needs a write-off request). Easy to undo, so Staff may do it; nothing here moves money.
 */
export async function inspectReturn(id: number, inspectionId: string, items: { orderLineId: number; condition: "sellable" | "damaged" }[]): Promise<ReturnInspectionResult> {
  const staff = await requireModule(RETURNS_MODULE);
  const refused = async <T extends { ok: false; reason: string }>(refusal: T): Promise<T> => {
    if (Number.isSafeInteger(id) && id >= 1) await auditReturnsDenied({ type: "return", id }, staff, "return.inspected", "inspect", refusal.reason, typeof inspectionId === "string" && UUID.test(inspectionId) ? { inspection_id: inspectionId } : {});
    return refusal;
  };
  if (!canWork(staff)) return refused({ ok: false, reason: READ_ONLY_REASON });
  if (!Number.isSafeInteger(id) || id < 1 || typeof inspectionId !== "string" || !UUID.test(inspectionId) || !Array.isArray(items)) return refused({ ok: false, reason: "Invalid inspection." });
  try {
    const [current] = await database()`select status, order_id from public.order_returns where id = ${id}`;
    if (!current) return refused({ ok: false, reason: "Return was not found." });
    const lines = await database()`select order_line_id, to_jsonb(order_return_items)->>'inspection_id' as inspection_id, to_jsonb(order_return_items)->>'condition' as condition from public.order_return_items where return_id = ${id}`;
    const resumed = lines.length > 0 && lines.every(line => line.inspection_id === inspectionId);
    if (!resumed && (current.status !== "goods received" || lines.some(line => line.condition))) return refused({ ok: false, reason: "Return is not ready to inspect or was already inspected." });
    const ids = new Set(items.map(item => item.orderLineId));
    if (!lines.length || ids.size !== items.length || ids.size !== lines.length || !lines.every(line => ids.has(Number(line.order_line_id))) ||
      !items.every(item => item.condition === "sellable" || item.condition === "damaged")) return refused({ ok: false, reason: "Mark every item sellable or damaged." });
    const result = await inspectStorefrontReturn(id, { action: "inspect", inspectionId, items: items.map(({ orderLineId, condition }) => ({ orderLineId, condition })) }, staff);
    if (!result.ok) return refused(result);
    const damaged = items.filter(item => item.condition === "damaged").length;
    // Sellable items go back into stock, so the event is a pending audit record (#743); the inspection id makes a replay one event.
    await auditReturnsDurable({ type: "return", id }, staff, "return.inspected",
      `${staff.name} inspected Return RMA-${id} (Order #${current.order_id}): ${items.length - damaged} sellable, ${damaged} damaged.`,
      { inspection_id: inspectionId, sellable: items.length - damaged, damaged }, `return:${id}:inspected:${inspectionId}`);
    revalidatePath("/(app)/refund-requests", "layout");
    revalidatePath(`/orders/${current.order_id}`);
    return result;
  } catch { return refused({ ok: false, reason: "Inspection is temporarily unavailable. Refresh the Return before retrying." }); }
}

/**
 * Write off a Return's damaged items. A Manager approves.
 * The limit is measured by the selling price of all the Return's items, per Return, not just the damaged ones.
 */
export async function writeOffReturn(id: number, options: ApprovalOptions = {}): Promise<ReturnInspectionResult | ApprovalResult> {
  const staff = await requireModule(RETURNS_MODULE);
  const refused = async <T extends { ok: false; reason: string }>(refusal: T): Promise<T> => {
    // A request waiting for a Manager is the approval workflow's own event, not a refusal.
    if (Number.isSafeInteger(id) && id >= 1 && !(refusal as ApprovalResult).approvalId) await auditReturnsDenied({ type: "return", id }, staff, "writeoff.approved", "write off the damaged items of", refusal.reason);
    return refusal;
  };
  if (!canWork(staff)) return refused({ ok: false, reason: READ_ONLY_REASON });
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  try {
    const [current] = await database()`select order_id from public.order_returns where id = ${id}`;
    if (!current) return refused({ ok: false, reason: "Return was not found." });
    const items = await database()`select to_jsonb(order_return_items)->>'inspection_id' as inspection_id, to_jsonb(order_return_items)->>'condition' as condition,
      to_jsonb(order_return_items)->>'written_off_at' as written_off_at from public.order_return_items where return_id = ${id}`;
    const damaged = items.filter(item => item.condition === "damaged");
    if (!damaged.length || items.some(item => !item.inspection_id)) return refused({ ok: false, reason: "This Return has no inspected damaged items to write off." });
    if (damaged.every(item => item.written_off_at)) return refused({ ok: false, reason: "These items were already written off." });
    const inspectionId = String(items[0].inspection_id);
    const [amount] = await database()`select coalesce(sum(quantity::bigint * price_in_centavos), 0)::text as selling from public.order_return_items where return_id = ${id}`;
    const result = await approvals().run(staff, { module: RETURNS_MODULE, action: "write-off", targetId: String(id),
      payload: { inspectionId, source: "return" }, amountInCentavos: Number(amount.selling) }, options, async () => {
      const done = await inspectStorefrontReturn(id, { action: "write-off", inspectionId }, staff);
      if (done.ok) {
        // Removing stock: a pending audit record (#743); the inspection id makes a replay one event.
        await auditReturnsDurable({ type: "return", id }, staff, "writeoff.approved",
          `Write-off of damaged items on Return RMA-${id} (Order #${current.order_id}) was approved and recorded by ${staff.name}.`,
          { inspection_id: inspectionId }, `return:${id}:writeoff.approved:${inspectionId}`);
      }
      return done;
    });
    if (result.ok) {
      revalidatePath("/(app)/refund-requests", "layout");
      revalidatePath(`/orders/${current.order_id}`);
      revalidatePath("/approvals");
      return result;
    }
    return refused(result);
  } catch { return refused({ ok: false, reason: "Write-off is temporarily unavailable. Refresh the Return before retrying." }); }
}

/**
 * A Manager extends an Order's Refund window once, by 24 hours, with a reason. Staff ask for it and see "Request approval".
 * It moves no money, so the amount is zero; the storefront refuses a second extension and a window that no longer applies.
 */
export async function extendRefundWindow(orderId: number, reason: string, options: ApprovalOptions = {}): Promise<{ ok: true; endsAt: Date } | { ok: false; reason: string } | ApprovalResult> {
  const staff = await requireModule(RETURNS_MODULE);
  const refused = async <T extends { ok: false; reason: string }>(refusal: T): Promise<T> => {
    if (Number.isSafeInteger(orderId) && orderId >= 1 && !(refusal as ApprovalResult).approvalId) await auditReturnsDenied({ type: "order", id: orderId }, staff, "return.window_extended", "extend the Refund window on", refusal.reason);
    return refusal;
  };
  if (!canWork(staff)) return refused({ ok: false, reason: READ_ONLY_REASON });
  if (!Number.isSafeInteger(orderId) || orderId < 1) return { ok: false, reason: "Invalid Order number." };
  const checked = parseInput(EXTEND_REASON, reason);
  if (!checked.ok) return refused({ ok: false, reason: checked.reason });
  const why = checked.data;
  try {
    const [order] = await database()<{ status: string; delivered_at: Date | null; extended_at: string | null }[]>`
      select status, delivered_at, to_jsonb(o)->>'refund_window_extended_at' as extended_at from public.orders o where id = ${orderId}`;
    if (!order) return refused({ ok: false, reason: "Order was not found." });
    if (order.extended_at) return refused({ ok: false, reason: "The Refund window was already extended once." });
    if (order.status !== "delivered" || !order.delivered_at) return refused({ ok: false, reason: "Only a delivered Order has a Refund window to extend." });
    const result = await approvals().run(staff, { module: RETURNS_MODULE, action: "return.extend-window", targetId: String(orderId),
      payload: { reason: why }, amountInCentavos: 0 }, { ...options, reason: options.reason ?? why }, async () => {
      const done = await extendStorefrontRefundWindow(orderId, why, { id: staff.username, name: staff.name });
      if (done.ok) {
        // A Manager approval: a pending audit record (#743). The window can be extended once, so the Order id is the identity.
        await auditReturnsDurable({ type: "order", id: orderId }, staff, "return.window_extended",
          `${staff.name} extended the Refund window on Order #${orderId} by 24 hours: ${why}`, { reason: why }, `order:${orderId}:window_extended`);
      }
      return done;
    });
    if (result.ok) {
      revalidatePath("/(app)/refund-requests", "layout");
      revalidatePath(`/orders/${orderId}`);
      revalidatePath("/approvals");
      return result;
    }
    return refused(result);
  } catch { return refused({ ok: false, reason: "The Refund window is temporarily unavailable. Refresh the Return before retrying." }); }
}

const DESTINATION_ROW = `to_jsonb(r)->>'refund_method' as refund_method, to_jsonb(r)->>'refund_account_name' as refund_account_name,
  to_jsonb(r)->>'refund_account_number' as refund_account_number, to_jsonb(r)->>'refund_bank_name' as refund_bank_name`;
type DestinationRow = { status: string; order_id: number; goods_required: boolean | null; final_resolution: ReturnResolution | null;
  refund_method: string | null; refund_account_name: string | null; refund_account_number: string | null; refund_bank_name: string | null };
async function destinationRow(id: number): Promise<DestinationRow | undefined> {
  const sql = database();
  const [row] = await sql<DestinationRow[]>`select r.status, r.order_id, r.goods_required, r.final_resolution, ${sql.unsafe(DESTINATION_ROW)} from public.order_returns r where r.id = ${id}`;

  return row;
}

/**
 * The full account number, only where refund processing needs it: an approved refund whose goods are back (or not required) and
 * that is not yet Refunded. Staff and Manager-level Roles (Admin included) only. Every look is audited, with the number masked.
 */
export async function revealRefundDestination(id: number): Promise<{ ok: true; destination: RefundDestination } | { ok: false; reason: string }> {
  const staff = await requireModule(RETURNS_MODULE);
  if (!canWork(staff)) return { ok: false, reason: READ_ONLY_REASON };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  try {
    const row = await destinationRow(id);
    if (!row) return { ok: false, reason: "Return was not found." };
    const ready = row.final_resolution === "refund" && (row.status === "goods received" || (row.status === "approved" && row.goods_required === false));
    if (!ready) return { ok: false, reason: "The full number is shown only when the refund is ready to be sent." };
    const destination = readDestination(row);
    if (!destination) return { ok: false, reason: "This Return has no confirmed refund destination." };
    await recordAudit(gatewayAuditTrail, {
      action: "return.refund_destination_viewed", module: RETURNS_MODULE, outcome: "success", actor: staffAuditActor(staff),
      target: { type: "return", id: String(id), display_name: `RMA-${id}` },
      description: `${staff.name} opened the full Refund destination on Return RMA-${id} (Order #${row.order_id}): ${describeMasked(maskDestination(destination))}.`,
      occurred_at: new Date().toISOString(), operationId: `return:${id}:refund_destination_viewed:${randomUUID()}`,
    });

    return { ok: true, destination };
  } catch { return { ok: false, reason: "The refund destination is temporarily unavailable. Try again." }; }
}

/**
 * A Manager changes a locked Refund destination, with a reason and the Customer's confirmation, before money is sent. Staff see
 * "Request approval". Never optimistic: it decides where money goes. The approval request holds only the masked form and a digest,
 * never the full number, and the Audit Event records the number masked.
 */
export async function changeRefundDestination(
  id: number,
  input: DestinationInput & { reason: string; customerConfirmed: boolean },
  options: ApprovalOptions = {},
): Promise<{ ok: true; destination: MaskedRefundDestination } | { ok: false; reason: string } | ApprovalResult> {
  const staff = await requireModule(RETURNS_MODULE);
  const refused = async <T extends { ok: false; reason: string }>(refusal: T): Promise<T> => {
    if (Number.isSafeInteger(id) && id >= 1 && !(refusal as ApprovalResult).approvalId) await auditReturnsDenied({ type: "return", id }, staff, "return.refund_destination_changed", "change the Refund destination on", refusal.reason);
    return refusal;
  };
  if (!canWork(staff)) return refused({ ok: false, reason: READ_ONLY_REASON });
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  const checked = checkDestination(input);
  if (!checked.ok) return refused(checked);
  const typed = parseInput(DESTINATION_REASON, input.reason);
  if (!typed.ok) return refused({ ok: false, reason: typed.reason });
  const why = typed.data;
  if (input.customerConfirmed !== true) return refused({ ok: false, reason: "The Customer must confirm the new destination before it can change." });
  const next = checked.destination;
  try {
    const row = await destinationRow(id);
    if (!row) return refused({ ok: false, reason: "Return was not found." });
    if (!mayChangeDestination(row.status, row.final_resolution)) return refused({ ok: false, reason: "The destination can change only on an approved refund that has not been sent yet." });
    const current = readDestination(row);
    if (current && sameDestination(current, next)) return refused({ ok: false, reason: "That is already the confirmed destination." });
    const from = current ? describeMasked(maskDestination(current)) : "none";
    const to = describeMasked(maskDestination(next));
    const result = await approvals().run(staff, { module: RETURNS_MODULE, action: "return.change-destination", targetId: String(id),
      payload: { to, digest: destinationDigest(next) }, amountInCentavos: 0 }, { ...options, reason: options.reason ?? why }, async () => {
      const done = await changeStorefrontRefundDestination(id, { ...next, reason: why, customerConfirmed: true }, { id: staff.username, name: staff.name });
      if (done.ok) {
        // Decides where money goes: a pending audit record (#743).
        await auditReturnsDurable({ type: "return", id }, staff, "return.refund_destination_changed",
          `${staff.name} changed the Refund destination on Return RMA-${id} (Order #${row.order_id}) from ${from} to ${to}, with the Customer's confirmation: ${why}`,
          { from, to, reason: why, customerConfirmed: true }, `return:${id}:refund_destination_changed:${done.changedAt.getTime()}`);
      }
      return done.ok ? { ok: true as const, destination: maskDestination(next) } : done;
    });
    if (result.ok) {
      revalidatePath("/(app)/refund-requests", "layout");
      revalidatePath("/approvals");
      return result;
    }
    return refused(result);
  } catch { return refused({ ok: false, reason: "The refund destination is temporarily unavailable. Refresh the Return before retrying." }); }
}
