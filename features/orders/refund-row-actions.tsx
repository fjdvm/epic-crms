"use client";

import { formatPesos } from "@/features/customer-profiles/format";
import { MarkRefundedDialog } from "@/features/returns/mark-refunded";

import { OrderActionDialog } from "./action-dialog";
import { checkRefundWithXendit, markRefunded, payRefundToAccount, retryRefund } from "./refund-actions";
import type { RefundRow, RefundState } from "./refunds";

/**
 * A Manager's actions on one refund. Money moves, so each waits for the server (spinner, no optimistic change).
 * Since 2026-12-13 refunds are sent by hand: Refunded… records the amount sent, the reference number and the screenshot.
 * An older Xendit refund keeps Check (asks Xendit about one it has not confirmed), Retry (sends a refused one again) and
 * Pay to an account instead (turns a refused GCash or Maya refund into a payout, epic-crms#914), and can be marked Refunded
 * by hand when Xendit could not send it.
 */
export function RefundRowActions({ refund, status }: { refund: Pick<RefundRow, "refundId" | "rail" | "amountInCentavos" | "account" | "number">; status: RefundState }) {
  const refundId = refund.refundId;
  if (!refundId) return null;
  const rail = refund.rail;
  const markable = (status === "pending" && rail === "manual") || status === "failed" || status === "waiting-destination";
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {status === "pending" && rail !== "manual" && (
        <OrderActionDialog trigger="Check with Xendit" triggerVariant="ghost" title="Check this refund with Xendit?"
          description="Asks Xendit whether it sent this refund. It never sends the money twice." confirm="Check" busy="Checking…"
          run={() => checkRefundWithXendit(refundId)} successMessage="Checked with Xendit." />
      )}
      {status === "failed" && rail !== "manual" && (
        <OrderActionDialog trigger="Retry" triggerVariant="ghost" title="Send this refund again through Xendit?"
          description="Xendit refused it before, so nothing was sent. This sends it again." confirm="Send again" busy="Sending…"
          run={() => retryRefund(refundId)} successMessage="Sent again through Xendit." />
      )}
      {status === "failed" && rail === "xendit-refund" && (
        <OrderActionDialog trigger="Pay to an account instead" triggerVariant="ghost" title="Pay this refund to an account instead?"
          description="Xendit could not refund the GCash or Maya payment. We'll email the Customer a link to give a GCash, Maya or bank account, and Xendit sends the money there once they save it."
          confirm="Email the Customer" busy="Switching…"
          run={() => payRefundToAccount(refundId)} successMessage="Switched to a payout. The Customer was emailed the account link." />
      )}
      {markable && (
        <MarkRefundedDialog id={refundId} title={`Mark ${refund.number}'s refund Refunded?`} approvedInCentavos={refund.amountInCentavos}
          account={refund.account ?? null} module="Orders" run={(input) => markRefunded(refundId, input, "Orders")}
          successMessage={`Refunded. The Customer is emailed with the reference number. Approved ${formatPesos(refund.amountInCentavos)}.`} />
      )}
    </div>
  );
}
