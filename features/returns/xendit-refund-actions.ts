"use server";

import { revalidatePath } from "next/cache";

import { approvals } from "@/features/approvals/server";
import type { ApprovalOptions, ApprovalResult } from "@/features/approvals/workflow";
import { formatPesos } from "@/features/customer-profiles/format";
import { crmsDatabase } from "@/lib/crms-db";
import { database } from "@/lib/db";
import { RETURNS_MODULE } from "@/lib/portal/config";
import { canWork, READ_ONLY_REASON } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { refundStorefrontReturn, type RefundResult } from "@/lib/storefront";

import { writeOffInIms } from "./ims-write-off";
import { refundFacts } from "./refund-facts";
import { checkRefund } from "./refund-rules";
import { auditReturnsDenied, auditReturnsDurable } from "./returns-audit";
import { cleanMessage } from "@/lib/validation/normalize";

/**
 * Refunds a Return through Xendit, back to how the Customer paid (or to the account they confirmed, for Cash on
 * Delivery). Money moves, so a Manager decides: a Manager sends it directly; Staff request approval with a reason and
 * carry it out once approved, and the refund is then named after the approving Manager. It is never optimistic: the
 * Return becomes Refunded only when Xendit confirms the money arrived.
 */
export async function refundReturnThroughXendit(id: number, deliveryFeeReason?: string, options: ApprovalOptions = {}): Promise<RefundResult | ApprovalResult> {
  const staff = await requireModule(RETURNS_MODULE);
  const refused = async <T extends { ok: false; reason: string; approvalId?: string }>(refusal: T): Promise<T> => {
    if (!refusal.approvalId && Number.isSafeInteger(id) && id >= 1) await auditReturnsDenied({ type: "return", id }, staff, "return.refund_started", "refund", refusal.reason);
    return refusal;
  };
  if (!canWork(staff)) return refused({ ok: false, reason: READ_ONLY_REASON });
  if (!Number.isSafeInteger(id) || id < 1) return refused({ ok: false, reason: "Invalid Return number." });
  const cleaned = typeof deliveryFeeReason === "string" ? cleanMessage(deliveryFeeReason).slice(0, 500).trim() : "";
  const feeReason = cleaned || undefined;
  try {
    const [current] = await database()<{ status: string; goods_required: boolean | null; order_id: number; final_resolution: string | null }[]>`
      select status, goods_required, order_id, final_resolution from public.order_returns where id = ${id}`;
    if (!current) return refused({ ok: false, reason: "Return was not found." });
    const ready = current.final_resolution === "refund" && ((current.status === "approved" && current.goods_required === false) || current.status === "goods received");
    if (!ready) return refused({ ok: false, reason: "This Return is not ready for its refund; refresh it before trying again." });
    if (current.goods_required === true) {
      const [pending] = await database()`select count(*)::int as count from public.order_return_items where return_id = ${id}
        and coalesce(to_jsonb(order_return_items)->>'condition', '') = ''`;
      if (pending.count > 0) return refused({ ok: false, reason: "Inspect the returned items first." });
    }
    const facts = await refundFacts(id, current.order_id);
    if (!facts) return refused({ ok: false, reason: "Return was not found." });
    const checked = checkRefund({ ...facts, deliveryFeeReason: feeReason });
    if (!checked.ok) return refused({ ok: false, reason: checked.error });
    const amount = facts.itemsInCentavos + checked.deliveryFeeInCentavos;
    const [selling] = await database()`select coalesce(sum(quantity::bigint * price_in_centavos), 0)::text as selling from public.order_return_items where return_id = ${id}`;

    const result = await approvals().run(staff, { module: RETURNS_MODULE, action: "return.refund", targetId: String(id),
      payload: { status: "refunded", ...(feeReason ? { deliveryFee: true } : {}) }, amountInCentavos: Number(selling.selling) }, options, async (): Promise<RefundResult> => {
      // The refund carries the name of the Manager who decided it: this Manager, or the one who approved the Staff request.
      let approvedBy = staff.name;
      if (options.approvalId) {
        const [request] = await crmsDatabase()<{ manager_name: string | null }[]>`select manager_name from crms.approval_requests where id = ${options.approvalId}`;
        approvedBy = request?.manager_name ?? staff.name;
      }
      const sent = await refundStorefrontReturn(id, { staffId: staff.username, staffName: approvedBy, ...(feeReason ? { deliveryFeeReason: feeReason } : {}) });
      if (sent.ok) {
        await auditReturnsDurable({ type: "return", id }, staff, "return.refund_started",
          `${staff.name} refunded Return RMA-${id} (Order #${current.order_id}) through Xendit: ${formatPesos(amount)}${feeReason ? `, Delivery fee included (${feeReason})` : ""}, approved by ${approvedBy}.`,
          { amountInCentavos: amount, refundId: sent.refund.id, rail: sent.refund.rail, approvedBy, deliveryFeeIncluded: Boolean(feeReason) }, `return:${id}:refund_started`);
        // A refunded product that does not come back is a company loss: IMS gets a Stock Write-Off for its lot (owner's
        // decision, 2026-12-06). Goods that came back are written off at inspection instead. A failure here never undoes
        // the refund; the Return shows it with Retry write-off.
        if (current.goods_required !== true) {
          await writeOffInIms(id, { id: staff.username, name: approvedBy }, staff)
            .catch(error => console.error("The IMS write-off could not be sent", error));
        }
      }
      return sent;
    });
    if (!result.ok) return refused(result);
    revalidatePath(`/refund-requests/${id}`);
    revalidatePath("/refund-requests");
    revalidatePath("/transactions");
    return result;
  } catch (error) {
    console.error("A Return refund could not be started", error);
    return refused({ ok: false, reason: "The refund could not be started. Open Transactions and check it before trying again." });
  }
}
