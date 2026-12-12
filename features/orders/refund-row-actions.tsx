"use client";

import { CharCount } from "@/components/ui/char-count";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { uploadFile } from "@/features/files/client";

import { OrderActionDialog } from "./action-dialog";
import { DeliveryPhotoPicker } from "./delivery-photo-picker";
import { checkRefundWithXendit, payRefundToAccount, recordRefundByHand, retryRefund } from "./refund-actions";
import type { RefundRow, RefundState } from "./refunds";

/**
 * A Manager's actions on one refund. Money moves, so each waits for the server (spinner, no optimistic change):
 * Check asks Xendit about a refund it has not confirmed; Retry sends a refused one again; Record sent by hand is the
 * fallback when Xendit cannot send it at all. Pay to an account instead turns a refused GCash or Maya refund into a payout
 * to an account the Customer gives (epic-crms#914).
 */
export function RefundRowActions({ refundId, status, rail }: { refundId: string; status: RefundState; rail?: RefundRow["rail"] }) {
  const [proof, setProof] = useState<File | null>(null);
  const [reference, setReference] = useState("");
  if (status === "pending") {
    return (
      <div className="mt-1">
        <OrderActionDialog trigger="Check with Xendit" triggerVariant="ghost" title="Check this refund with Xendit?"
          description="Asks Xendit whether it sent this refund. It never sends the money twice." confirm="Check" busy="Checking…"
          run={() => checkRefundWithXendit(refundId)} successMessage="Checked with Xendit." />
      </div>
    );
  }
  if (status !== "failed" && status !== "waiting-destination") return null;
  return (
    <div className="mt-1 flex gap-1">
      {status === "failed" && (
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
      <OrderActionDialog trigger="Record sent by hand" triggerVariant="ghost" title="Record this refund as sent by hand?"
        description="Only when you sent the money yourself, outside Xendit. Attach the transfer screenshot and its reference."
        confirm="Record refund" busy="Saving…" disabled={proof === null || reference.trim().length < 4}
        run={async () => {
          const uploaded = await uploadFile("Orders", proof as File);
          if (!uploaded.ok) return uploaded;
          return recordRefundByHand(refundId, uploaded.reference, reference);
        }}
        successMessage="Recorded as sent by hand.">
        <div className="space-y-3">
          <DeliveryPhotoPicker photo={proof} onChange={setProof} label="Transfer screenshot" />
          <div className="space-y-1.5">
            <Label required htmlFor={`manual-ref-${refundId}`} className="text-[13px] font-medium text-foreground">Transfer reference</Label>
            <Input id={`manual-ref-${refundId}`} value={reference} maxLength={100} onChange={(event) => setReference(event.target.value)} />
            <CharCount value={reference} max={100} />
          </div>
        </div>
      </OrderActionDialog>
    </div>
  );
}
