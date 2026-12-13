"use client";

import { useState, type ReactNode } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CharCount } from "@/components/ui/char-count";
import { formatPesos } from "@/features/customer-profiles/format";
import { uploadFile } from "@/features/files/client";
import { OrderActionDialog } from "@/features/orders/action-dialog";
import { DeliveryPhotoPicker } from "@/features/orders/delivery-photo-picker";
import type { MarkRefundedInput } from "@/features/orders/refund-actions";

import { accountLine, accountSourceLabel, type RefundAccount } from "./refund-account-view";

type Result = { ok: true } | { ok: false; reason: string };

/** Where to send the money: in full for the Manager who sends it, with where the account came from. */
export function RefundAccountBox({ account, full = true }: { account: RefundAccount | null; full?: boolean }) {
  if (!account) {
    return (
      <p role="note" className="rounded-[10px] bg-[#fdf1d8] p-3 text-[13px] text-[#8a5a00]">
        The Customer gave no account and has no contact number. Contact them for a GCash, Maya or bank account before sending.
      </p>
    );
  }
  const source = accountSourceLabel(account);
  return (
    <dl aria-label="Send the refund to" className="space-y-1 rounded-[10px] bg-[#f5f0ff] p-3 text-[13px] text-[#3f3f46]">
      <div className="flex justify-between gap-3"><dt>Send to</dt><dd className="font-medium text-[#18181b]">{accountLine(account, full)}</dd></div>
      <div className="flex justify-between gap-3"><dt>Account name</dt><dd className="font-medium text-[#18181b]">{account.accountName}</dd></div>
      {source && <div className="flex justify-between gap-3"><dt>From</dt><dd>{source}</dd></div>}
    </dl>
  );
}

/**
 * "Refunded…" (owner's decision, 2026-12-13): the Manager sent the money outside the system, then records the amount sent,
 * the transfer's reference number and a screenshot of it. Money moved, so it is never optimistic: the dialog waits for the
 * server (spinner within 100 ms) and a refusal is shown in plain words. `run` gets the uploaded screenshot's reference.
 */
export function MarkRefundedDialog({ id, title, approvedInCentavos, account, module, run, successMessage, children, trigger = "Refunded…" }: {
  id: string;
  title: string;
  /** What was approved, shown as a hint: the Manager types what they actually sent. */
  approvedInCentavos: number;
  account: RefundAccount | null;
  module: "Returns" | "Orders";
  run: (input: MarkRefundedInput) => Promise<Result>;
  successMessage: string;
  /** Extra fields above the amount, such as a Return's Delivery fee. */
  children?: ReactNode;
  trigger?: string;
}) {
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [proof, setProof] = useState<File | null>(null);
  const ready = /^\s*₱?\s*[\d,]+(\.\d{1,2})?\s*$/.test(amount) && Number(amount.replace(/[₱,\s]/g, "")) > 0 && reference.trim().length >= 4 && proof !== null;
  return (
    <OrderActionDialog
      trigger={trigger}
      title={title}
      description="Send the money outside the system first, then record what you sent. The Customer sees the reference number and the screenshot."
      confirm="Mark refunded"
      busy="Saving…"
      disabled={!ready}
      run={async () => {
        const uploaded = await uploadFile(module, proof as File);
        if (!uploaded.ok) return uploaded;
        return run({ amount, reference, proof: uploaded.reference });
      }}
      successMessage={successMessage}
    >
      <RefundAccountBox account={account} />
      {children}
      <div className="space-y-1.5">
        <Label required htmlFor={`refund-amount-${id}`} className="text-[13px] font-medium text-foreground">Amount sent</Label>
        <Input id={`refund-amount-${id}`} inputMode="decimal" placeholder="₱0.00" value={amount} maxLength={16} onChange={(event) => setAmount(event.target.value)} />
        <p className="text-xs text-[#71717a]">Approved: {formatPesos(approvedInCentavos)}.</p>
      </div>
      <div className="space-y-1.5">
        <Label required htmlFor={`refund-reference-${id}`} className="text-[13px] font-medium text-foreground">Reference number</Label>
        <Input id={`refund-reference-${id}`} value={reference} maxLength={100} onChange={(event) => setReference(event.target.value)} />
        <CharCount value={reference} max={100} />
      </div>
      <DeliveryPhotoPicker photo={proof} onChange={setProof} label="Transfer screenshot" />
    </OrderActionDialog>
  );
}
