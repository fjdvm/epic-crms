"use client";

import { NumericInput } from "@/components/ui/numeric-input";
import { Check } from "lucide-react";
import { useState } from "react";
import { uploadFile } from "@/features/files/client";

import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { OrderActionDialog } from "@/features/orders/action-dialog";
import { DeliveryPhotoPicker } from "@/features/orders/delivery-photo-picker";

import type { ApprovalView } from "@/features/approvals/view";
import { waitingLabel, WAITING } from "@/features/approvals/view";
import { formatPesos } from "@/features/customer-profiles/format";
import { refundDestination } from "@/features/orders/payment-methods";
import { requiredMark } from "@/lib/required";
import { useShownStatus, type SavedProof } from "./optimistic-status";
import { REFUND_FIELDS, REFUND_METHODS, refundMethodLabel, TRANSFER_VERIFIED, todayInManila } from "./refund-record";
import { saveRefundProof } from "./refund-proof-actions";
import type { ShopRole } from "@/lib/portal/roles";
import { approveReturn, declineReturn, decideReturn, markReturnGoodsReceived, markReturnRefunded, markReturnReplaced, type ReturnOutcome } from "./actions";
import { refundReturnThroughXendit } from "./xendit-refund-actions";
import { declineAsCourierDamage } from "./courier-damage-actions";
import type { ReplacementStock } from "./replacement-stock";
import { RequestApproval, RequestDecision } from "./request-approval";
import type { ReturnResolution, ReturnStatus } from "./returns";

type Step = "approve" | "decline" | "receive" | "refund" | "replace";

/** The steps a Return in this state offers; mirrors the checks `decide` makes on the server. */
export function availableSteps(
  status: ReturnStatus,
  goodsRequired: boolean | null,
  finalResolution: ReturnResolution | null,
): Step[] {
  if (status === "requested") return ["approve", "decline"];
  const finish: Step[] = finalResolution === "refund" ? ["refund"] : finalResolution === "replacement" ? ["replace"] : [];
  if (status === "approved") return goodsRequired === true ? ["receive"] : goodsRequired === false ? finish : [];
  if (status === "goods received") return finish;

  return [];
}

/** Only an approved request adds an argument, so everyday calls stay as they were. */
const withApproval = (approvalId?: string) => (approvalId ? [{ approvalId }] : []);

const RESOLUTIONS: [ReturnResolution, string][] = [["refund", "Refund"], ["replacement", "Replacement"]];

function Approve({ id, number, preferred, approvalId }: { id: number; number: string; preferred: ReturnResolution; approvalId?: string }) {
  const [goodsRequired, setGoodsRequired] = useState<boolean | null>(null);
  const [resolution, setResolution] = useState<ReturnResolution>(preferred);

  return (
    <OrderActionDialog
      trigger="Approve"
      title={`Approve ${number}?`}
      description="The Customer is told the Return is approved."
      confirm="Approve Return"
      busy="Approving…"
      disabled={goodsRequired === null}
      run={() => approveReturn(id, goodsRequired as boolean, resolution, ...withApproval(approvalId))}
      successMessage={`${number} approved.`}
    >
      <fieldset className="space-y-2">
        <legend className={`text-[13px] font-medium text-foreground ${requiredMark}`}>Resolution</legend>
        {RESOLUTIONS.map(([value, label]) => (
          <label key={value} className="flex items-center gap-2 text-[#1f1a2e]">
            <input
              type="radio"
              name={`resolution-${id}`}
              checked={resolution === value}
              onChange={() => setResolution(value)}
            />
            {label}
            {value === preferred && <span className="text-xs text-[#6e6680]">(Customer&apos;s preference)</span>}
          </label>
        ))}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className={`text-[13px] font-medium text-foreground ${requiredMark}`}>
          Must the goods come back?
        </legend>
        {([[true, "Yes, the Customer returns the goods"], [false, "No, refund without the goods"]] as const).map(
          ([value, label]) => (
            <label key={String(value)} className="flex items-center gap-2 text-[#1f1a2e]">
              <input
                type="radio"
                name={`goods-required-${id}`}
                checked={goodsRequired === value}
                onChange={() => setGoodsRequired(value)}
              />
              {label}
            </label>
          ),
        )}
      </fieldset>
    </OrderActionDialog>
  );
}

function Decline({ id, number, approvalId }: { id: number; number: string; approvalId?: string }) {
  const [reason, setReason] = useState("");

  return (
    <OrderActionDialog
      trigger="Decline"
      tone="destructive"
      title={`Decline ${number}?`}
      description="The Customer is told why. A declined Return cannot be reopened."
      confirm="Decline Return"
      busy="Declining…"
      keepLabel="Keep Return"
      disabled={!reason.trim()}
      run={() => declineReturn(id, reason, ...withApproval(approvalId))}
      successMessage={`${number} declined.`}
    >
      <div className="space-y-1.5">
        <Label required htmlFor={`decline-reason-${id}`} className="text-[13px] font-medium text-foreground">
          Reason
        </Label>
        <Textarea
          id={`decline-reason-${id}`} aria-required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Why this Return is declined"
        />
      </div>
    </OrderActionDialog>
  );
}

/** What the Figma "Issue refund" dialog shows about the Return being refunded. */
export interface RefundContext {
  customerName: string; amount: number; paymentMethod: string; items: { name: string; quantity: number }[];
  /** The Order's Delivery fee when a Manager may include it in this refund (wrong or defective item, not refunded yet); 0 otherwise. */
  deliveryFee?: number;
  /** The method the Customer confirmed for this refund; the sent-by choice starts there. */
  destinationMethod?: string | null;
  /** The refund proof and details Staff already saved, with what the Proof reader found (#615); null until they save one. */
  saved?: SavedProof | null;
}

const FIELD = "h-9 w-full rounded-lg border border-[#e4e4e7] bg-white px-3 text-sm text-[#18181b]";
const pesoText = (centavos: number) => (centavos / 100).toFixed(2);

/** Step one of a refund: save the proof and the details of the money sent, so the Proof reader's findings can be checked before the Return is marked Refunded (#615). */
function SaveProof({ id, number, context, canIncludeFee = false }: { id: number; number: string; context?: RefundContext; canIncludeFee?: boolean }) {
  const saved = context?.saved ?? null;
  const [proof, setProof] = useState<File | null>(null);
  const [sentAmount, setSentAmount] = useState<string | null>(null);
  const [sentVia, setSentVia] = useState(context?.destinationMethod ?? "");
  const [sentOn, setSentOn] = useState(() => todayInManila());
  const [sentReference, setSentReference] = useState("");
  const [withFee, setWithFee] = useState(false);
  const [feeReason, setFeeReason] = useState("");
  const destination = context ? refundDestination(context.paymentMethod) : null;
  const feeOffered = canIncludeFee && (context?.deliveryFee ?? 0) > 0;
  const fee = feeOffered && withFee ? context!.deliveryFee! : 0;
  const amount = context ? formatPesos(context.amount + fee) : null;
  const typedAmount = sentAmount ?? (context ? pesoText(context.amount + fee) : "");
  const detailsMissing = !typedAmount.trim() || !sentVia || !sentOn || sentReference.trim().length < 4;

  return (
    <OrderActionDialog
      trigger={saved ? "Replace refund proof" : "Save refund proof"}
      triggerVariant="outline"
      title="Save refund proof"
      description={context
        ? `${number} · ${context.customerName} · paid ${amount}${destination ? ` via ${destination}` : ""}`
        : "Only save this once the money has been paid back to the Customer outside CREOMS."}
      confirm="Save proof"
      busy="Saving…"
      disabled={proof === null || detailsMissing || (feeOffered && withFee && !feeReason.trim())}
      // Recording a refund is a money step: no optimistic update; the spinner shows at once and a refusal is told in plain words.
      run={async () => {
        const uploaded = await uploadFile("Returns", proof as File);
        if (!uploaded.ok) return uploaded;
        const form = new FormData();
        form.set("proof", uploaded.reference);
        form.set(REFUND_FIELDS.amount, typedAmount); form.set(REFUND_FIELDS.method, sentVia);
        form.set(REFUND_FIELDS.date, sentOn); form.set(REFUND_FIELDS.reference, sentReference.trim());
        if (feeOffered && withFee) { form.set("includeDeliveryFee", "true"); form.set("deliveryFeeReason", feeReason.trim()); }

        return saveRefundProof(id, form);
      }}
      successMessage="Refund proof saved. Check the Proof reader's findings, then mark the Return refunded."
    >
      {context && (
        <>
          <div className="space-y-2">
            <p className="text-[13px] font-medium text-[#27272a]">Items to refund</p>
            {context.items.map((item) => (
              <p key={item.name} className="flex items-center gap-2.5 text-sm text-[#18181b]">
                <Check aria-hidden className="size-4 rounded bg-[#7c3aed] p-0.5 text-white" />
                <span>{item.name} × {item.quantity}</span>
              </p>
            ))}
          </div>
          {destination && (
            <div className="space-y-1">
              <p className="text-[13px] font-medium text-[#27272a]">Refund to</p>
              <div className="rounded-lg border-[1.5px] border-[#8b5cf6] bg-[#f5f0ff] px-3 py-2.5">
                <p className="text-sm font-medium text-[#18181b]">Send back by {destination}</p>
                <p className="text-xs text-[#71717a]">Send {amount} to the Customer, then upload proof below</p>
              </div>
            </div>
          )}
          <div className="space-y-1">
            <p className="text-[13px] font-medium text-[#27272a]">Refund amount</p>
            <dl className="space-y-1 rounded-lg border border-[#e4e4e7] px-3 py-2.5 text-sm text-[#18181b]">
              <div className="flex justify-between"><dt>Items</dt><dd>{formatPesos(context.amount)}</dd></div>
              <div className="flex justify-between"><dt>Delivery fee</dt><dd>{formatPesos(fee)}</dd></div>
              <div className="flex justify-between border-t border-[#e4e4e7] pt-1 font-medium"><dt>Total</dt><dd>{amount}</dd></div>
            </dl>
            <p className="text-xs text-[#71717a]">
              {fee > 0 ? "Items are the amount paid after discounts, plus the Delivery fee a Manager chose to include." : "The amount paid for these items, after discounts. The Delivery fee is not included."}
            </p>
          </div>
          {feeOffered && (
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-[13px] font-medium text-[#27272a]">
                <input type="checkbox" checked={withFee} onChange={(e) => setWithFee(e.target.checked)} />
                Also refund the Delivery fee ({formatPesos(context!.deliveryFee!)})
              </label>
              {withFee && (
                <>
                  <Label required htmlFor={`fee-reason-${id}`} className="text-[13px] font-medium text-foreground">Reason</Label>
                  <Textarea id={`fee-reason-${id}`} aria-required value={feeReason} onChange={(e) => setFeeReason(e.target.value)} placeholder="Why the shop is refunding the Delivery fee" />
                </>
              )}
            </div>
          )}
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label required htmlFor={`refund-amount-${id}`} className="text-[13px] font-medium text-foreground">Amount sent (₱)</Label>
          <NumericInput id={`refund-amount-${id}`} aria-required kind="peso" className={FIELD} value={typedAmount} onChange={(e) => setSentAmount(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label required htmlFor={`refund-method-${id}`} className="text-[13px] font-medium text-foreground">Sent by</Label>
          <Select value={sentVia} onValueChange={setSentVia}>
            <SelectTrigger id={`refund-method-${id}`} aria-required><SelectValue placeholder="Choose…" /></SelectTrigger>
            <SelectContent>
              {REFUND_METHODS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label required htmlFor={`refund-date-${id}`} className="text-[13px] font-medium text-foreground">Date sent</Label>
          <input id={`refund-date-${id}`} aria-required type="date" max={todayInManila()} className={FIELD} value={sentOn} onChange={(e) => setSentOn(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label required htmlFor={`refund-reference-${id}`} className="text-[13px] font-medium text-foreground">Reference</Label>
          <input id={`refund-reference-${id}`} aria-required className={FIELD} maxLength={100} value={sentReference} onChange={(e) => setSentReference(e.target.value)} placeholder="Transfer reference" />
        </div>
      </div>
      <DeliveryPhotoPicker photo={proof} onChange={setProof} label="Refund proof" />
      <p className="rounded-lg bg-[#fffbeb] px-3 py-2.5 text-[13px] text-[#92400e]">Saved on the Return for you to check. The Return is not marked Refunded and the Customer is not told until you do that next.</p>
    </OrderActionDialog>
  );
}

/** Step two: the saved details and the Proof reader's findings, a reminder to verify the real transfer, then Mark refunded. */
function MarkRefunded({ id, number, approvalId, context, showRefunded }: { id: number; number: string; approvalId?: string; context?: RefundContext; showRefunded?: () => void }) {
  const saved = context?.saved ?? null;
  const [verified, setVerified] = useState(false);
  if (!saved) return null;
  const amount = formatPesos(saved.amountInCentavos);
  const blocked = saved.reading ? "The Proof reader is still checking the refund proof. Wait for its findings." : saved.unresolved.length > 0 ? `Correct or proceed past the flagged details on the Refund proof card first: ${saved.unresolved.join(", ")}.` : null;

  return (
    <OrderActionDialog
      trigger="Mark refunded"
      title="Mark refunded"
      description={`${number}${context ? ` · ${context.customerName}` : ""} · ${amount} sent by ${refundMethodLabel(saved.method)}`}
      confirm={`Mark ${amount} refunded`}
      busy="Saving…"
      disabled={!verified || blocked !== null}
      onOptimistic={showRefunded}
      run={() => {
        const form = new FormData();
        form.set(TRANSFER_VERIFIED, "true");
        return approvalId ? markReturnRefunded(id, form, { approvalId }) : markReturnRefunded(id, form);
      }}
      successMessage={`${number} marked refunded.`}
    >
      <dl className="space-y-1 rounded-lg border border-[#e4e4e7] px-3 py-2.5 text-sm text-[#18181b]">
        <div className="flex justify-between gap-3"><dt>Amount</dt><dd>{amount}</dd></div>
        <div className="flex justify-between gap-3"><dt>Sent by</dt><dd>{refundMethodLabel(saved.method)}</dd></div>
        <div className="flex justify-between gap-3"><dt>Date</dt><dd>{saved.refundedOn}</dd></div>
        <div className="flex justify-between gap-3"><dt>Reference</dt><dd className="break-all text-right">{saved.reference}</dd></div>
      </dl>
      {blocked && <p role="alert" className="rounded-lg bg-[#fdf1d8] px-3 py-2.5 text-[13px] text-[#8a5a00]">{blocked}</p>}
      <p className="rounded-lg bg-[#fffbeb] px-3 py-2.5 text-[13px] text-[#92400e]">The Proof reader only extracts details. Matching details are not proof of payment. Verify the real transfer with the payment provider before marking the Return refunded.</p>
      <label className="flex items-start gap-2 text-[13px] font-medium text-[#27272a]">
        <input type="checkbox" aria-required className="mt-0.5" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
        <span className={requiredMark}>I verified the real transfer with the payment provider</span>
      </label>
    </OrderActionDialog>
  );
}

/**
 * The refund itself: Xendit sends the money back to how the Customer paid. Money moves, so it waits for the server
 * (no optimistic update); the Return becomes Refunded when Xendit confirms. Refunding by hand stays as the fallback.
 */
function RefundThroughXendit({ id, number, approvalId, context, canIncludeFee }: { id: number; number: string; approvalId?: string; context?: RefundContext; canIncludeFee?: boolean }) {
  const [includeFee, setIncludeFee] = useState(false);
  const [feeReason, setFeeReason] = useState("");
  const fee = canIncludeFee ? context?.deliveryFee ?? 0 : 0;
  const amount = (context?.amount ?? 0) + (includeFee ? fee : 0);
  return (
    <OrderActionDialog
      trigger="Refund through Xendit"
      // Once a proof is saved by hand, Mark refunded is the next step, so this one steps back to a quiet button.
      triggerVariant={context?.saved ? "outline" : undefined}
      title={`Refund ${number} through Xendit?`}
      description={`Xendit sends ${formatPesos(amount)} back to how the Customer paid. The Customer is emailed, and ${number} becomes Refunded once Xendit confirms the money arrived.`}
      confirm={`Refund ${formatPesos(amount)}`}
      busy="Refunding…"
      disabled={includeFee && !feeReason.trim()}
      run={() => refundReturnThroughXendit(id, includeFee ? feeReason : undefined, approvalId ? { approvalId } : {})}
      successMessage={`${formatPesos(amount)} is on its way back to the Customer. Follow it in Transactions.`}
    >
      {fee > 0 && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={includeFee} onChange={(event) => setIncludeFee(event.target.checked)} />
            Also refund the Delivery fee ({formatPesos(fee)})
          </label>
          {includeFee && (
            <div className="space-y-1.5">
              <Label required htmlFor={`xendit-fee-reason-${id}`} className="text-[13px] font-medium text-foreground">Why the Delivery fee comes back</Label>
              <Textarea id={`xendit-fee-reason-${id}`} aria-required value={feeReason} maxLength={500} rows={2} onChange={(event) => setFeeReason(event.target.value)} className="resize-none" />
            </div>
          )}
        </div>
      )}
    </OrderActionDialog>
  );
}

/** Both refund steps: Save the proof first; Mark refunded appears once a proof is saved. */
function RefundSteps({ id, number, approvalId, context, canIncludeFee, showRefunded }: { id: number; number: string; approvalId?: string; context?: RefundContext; canIncludeFee?: boolean; showRefunded?: () => void }) {
  const proof = context?.saved ?? null;

  return (
    <>
      <SaveProof id={id} number={number} context={context} canIncludeFee={canIncludeFee} />
      {proof && <MarkRefunded id={id} number={number} approvalId={approvalId} context={context} showRefunded={showRefunded} />}
    </>
  );
}

/** Where Staff's check of a Requested Return stands, for the Manager deciding it. */
function StaffCheck({ request }: { request: ApprovalView }) {
  const check = request.check;
  return (
    <div className="space-y-1 rounded-lg border border-[#e4e4e7] px-3 py-2.5 text-sm text-[#18181b]">
      <p className="text-[13px] font-medium text-[#27272a]">Checked by {request.requesterName}</p>
      {check && (
        <>
          <p>{check.inWindow ? "✓ Requested within the Refund window" : "✗ Requested after the Refund window closed"}</p>
          <p>{check.photoSupportsReason ? "✓ The photo supports the reason" : "✗ The photo does not clearly support the reason"}</p>
          {check.batchCodeMatches !== undefined && <p>{check.batchCodeMatches ? "✓ Batch code visible and matches" : "✗ Batch code missing or different"}</p>}
          {check.expiryMatches !== undefined && <p>{check.expiryMatches ? "✓ Expiry date visible and matches" : "✗ Expiry date missing or different"}</p>}
          {check.cause && <p className="font-medium">{check.cause === "courier-damage" ? "Cause: courier damage after handover (not covered)" : "Cause: product fault (covered)"}</p>}
        </>
      )}
      {request.reason && <p className="text-[#52525b]">“{request.reason}”</p>}
    </div>
  );
}

const OUTCOMES: [ReturnOutcome, string][] = [["reject", "Reject"], ["refund", "Refund"], ["replacement", "Replacement"]];

/**
 * Figma "Decide return": the Manager picks one outcome. Reject shows the reason to the Customer; Refund goes back the way the
 * Customer paid; Replacement is offered only when the items are in stock. Never optimistic: a Manager's decision waits for the server.
 */
function DecideReturn({ id, number, preferred, paymentMethod, stock, request }: {
  id: number; number: string; preferred: ReturnResolution; paymentMethod?: string; stock?: ReplacementStock; request?: ApprovalView;
}) {
  const short = stock?.state === "short";
  const [outcome, setOutcome] = useState<ReturnOutcome | null>(preferred === "replacement" && short ? null : preferred);
  const [goodsRequired, setGoodsRequired] = useState<boolean | null>(null);
  const [reason, setReason] = useState("");
  const destination = paymentMethod ? refundDestination(paymentMethod) : null;
  const ready = outcome === "reject" ? reason.trim().length > 0 : outcome !== null && goodsRequired !== null;

  return (
    <OrderActionDialog
      trigger="Decide return"
      title={`Decide ${number}`}
      description="Reject, refund or replace. The store tells the Customer."
      confirm={outcome === "reject" ? "Reject Return" : outcome === "replacement" ? "Approve replacement" : "Approve refund"}
      busy="Saving…"
      tone={outcome === "reject" ? "destructive" : "primary"}
      disabled={!ready}
      run={() => decideReturn(id, outcome === "reject" ? { outcome, reason } : { outcome: outcome as ReturnOutcome, goodsRequired: goodsRequired as boolean })}
      successMessage={outcome === "reject" ? `${number} rejected.` : outcome === "replacement" && goodsRequired === false ? `${number}: Replacement Order created.` : `${number} approved.`}
    >
      {request && <StaffCheck request={request} />}
      <fieldset className="space-y-2">
        <legend className={`text-[13px] font-medium text-foreground ${requiredMark}`}>Decision</legend>
        {OUTCOMES.map(([value, label]) => {
          const blocked = value === "replacement" && short;
          const hint = value === "reject" ? "The reason is shown to the Customer."
            : value === "refund" ? `Paid back${destination ? ` by ${destination}` : " the way the Customer paid"}.`
            : short ? `Out of stock: ${stock.items.map((item) => item.size ? `${item.product} (${item.size})` : item.product).join(", ")}.`
            : stock?.state === "unknown" ? "Stock could not be checked now; the store checks it when you confirm." : "A ₱0 Order linked to this one, packed and dispatched like any Order.";
          return (
            <label key={value} className={`flex items-start gap-2 ${blocked ? "text-[#a1a1aa]" : "text-[#1f1a2e]"}`}>
              <input type="radio" className="mt-1" name={`outcome-${id}`} disabled={blocked} checked={outcome === value} onChange={() => setOutcome(value)} />
              <span>
                <span className="block font-medium">{label}{value === preferred && <span className="ml-1 text-xs font-normal text-[#6e6680]">(Customer&apos;s preference)</span>}</span>
                <span className="block text-xs text-[#6e6680]">{hint}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      {outcome === "reject" && (
        <div className="space-y-1.5">
          <Label required htmlFor={`reject-reason-${id}`} className="text-[13px] font-medium text-foreground">Reason, shown to the Customer</Label>
          <Textarea id={`reject-reason-${id}`} aria-required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this Return is rejected" />
        </div>
      )}
      {(outcome === "refund" || outcome === "replacement") && (
        <fieldset className="space-y-2">
          <legend className={`text-[13px] font-medium text-foreground ${requiredMark}`}>Must the goods come back?</legend>
          {([[true, "Yes, inspect them before finishing"], [false, outcome === "refund" ? "No, refund without the goods" : "No, send the replacement now"]] as const).map(([value, label]) => (
            <label key={String(value)} className="flex items-center gap-2 text-[#1f1a2e]">
              <input type="radio" name={`decide-goods-${id}`} checked={goodsRequired === value} onChange={() => setGoodsRequired(value)} />{label}
            </label>
          ))}
        </fieldset>
      )}
    </OrderActionDialog>
  );
}

/** The Return's next steps, each behind a confirm dialog; refusals and uncertain answers surface as an error toast. */
export function ReturnActions({
  id,
  number,
  status,
  goodsRequired,
  preferredResolution,
  finalResolution,
  role = "manager",
  requests = [],
  refund,
  inWindow = true,
  stock,
  reasonLabel = "",
  label,
}: {
  id: number;
  number: string;
  status: ReturnStatus;
  goodsRequired: boolean | null;
  preferredResolution: ReturnResolution;
  finalResolution: ReturnResolution | null;
  role?: ShopRole | null;
  /** This Return's approval requests visible to the viewer. */
  requests?: ApprovalView[];
  /** What the Issue refund dialog shows; without it the dialog is the plain confirmation. */
  refund?: RefundContext;
  /** Whether the Customer asked inside the Refund window, worked out on the server. */
  inWindow?: boolean;
  /** Whether a replacement can be sent from stock; undefined when not read. */
  stock?: ReplacementStock;
  /** The Customer's reason, as Staff read it. */
  reasonLabel?: string;
  /** The batch code and expiry date from the label, for Staff's QA check. */
  label?: { batchCode: string | null; expiryDate: string | null };
}) {
  const { show } = useShownStatus(status);
  // Only a refund whose approval is already decided shows at once. A Manager's own decision waits for the server.
  const showRefunded = () => show("refunded");
  const steps = availableSteps(status, goodsRequired, finalResolution);
  if (role === null) return <p className="text-sm text-[#71717a]">View only</p>;
  const waiting = requests.find((r) => WAITING.includes(r.status));
  const ready = (action: string) => requests.find((r) => r.status === "approved" && r.action === action)?.id;
  const gated = steps.filter((s) => s !== "receive");
  const decideRequest = requests.find((r) => r.action === "return.decide" && WAITING.includes(r.status));
  if (role === "staff" && status === "requested") {
    // Staff never pick the outcome. An older approved step request can still be carried out.
    const finishable = gated.filter((s) => ready(`return.${s}`));
    return (
      <div className="flex flex-col items-end gap-2">
        {waiting && <span className="rounded-full bg-[#fdf1d8] px-3 py-1 text-xs font-medium text-[#8a5a00]">{waitingLabel(waiting.status)}</span>}
        <div className="flex items-center gap-2">
          {finishable.includes("approve") && <Approve id={id} number={number} preferred={preferredResolution} approvalId={ready("return.approve")} />}
          {finishable.includes("decline") && <Decline id={id} number={number} approvalId={ready("return.decline")} />}
          {!waiting && finishable.length === 0 && <RequestDecision id={id} number={number} inWindow={inWindow} reason={reasonLabel} label={label} />}
        </div>
      </div>
    );
  }
  if (role === "staff") {
    const finishable = gated.filter((s) => ready(`return.${s}`));
    return (
      <div className="flex flex-col items-end gap-2">
        {waiting && <span className="rounded-full bg-[#fdf1d8] px-3 py-1 text-xs font-medium text-[#8a5a00]">{waitingLabel(waiting.status)}</span>}
        <div className="flex items-center gap-2">
          {steps.includes("receive") && (
            <OrderActionDialog trigger="Mark goods received" title={`Mark goods received for ${number}?`} description="Confirm the returned goods have reached the store."
              confirm="Mark received" busy="Saving…" run={() => markReturnGoodsReceived(id)} successMessage={`${number} marked goods received.`} />
          )}
          {finishable.includes("refund") && <RefundThroughXendit id={id} number={number} approvalId={ready("return.refund")} context={refund} />}
          {finishable.includes("refund") && <RefundSteps id={id} number={number} approvalId={ready("return.refund")} context={refund} showRefunded={ready("return.refund") ? showRefunded : undefined} />}
          {finishable.includes("approve") && <Approve id={id} number={number} preferred={preferredResolution} approvalId={ready("return.approve")} />}
          {finishable.includes("decline") && <Decline id={id} number={number} approvalId={ready("return.decline")} />}
          {finishable.includes("replace") && (
            <OrderActionDialog trigger="Carry out approved replacement" title={`Mark ${number} replaced?`} description="Only confirm once the replacement has been sent to the Customer."
              confirm="Mark replaced" busy="Saving…" run={() => markReturnReplaced(id, ...withApproval(ready("return.replace")))} successMessage={`${number} marked replaced.`} />
          )}
          {!waiting && gated.length > 0 && finishable.length === 0 && <RequestApproval id={id} number={number} steps={gated as ("approve" | "decline" | "refund" | "replace")[]} preferred={preferredResolution} />}
        </div>
      </div>
    );
  }

  // An approved refund request (from Staff, or left from the old CEO step) is carried out with its approval.
  const refundApproved = ready("return.refund");
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {decideRequest && <span className="rounded-full bg-[#fdf1d8] px-3 py-1 text-xs font-medium text-[#8a5a00]">{decideRequest.requesterName} asked you to decide</span>}
      {status === "requested" && <DecideReturn id={id} number={number} preferred={preferredResolution} paymentMethod={refund?.paymentMethod} stock={stock} request={decideRequest} />}
      {status === "requested" && (
        <OrderActionDialog
          trigger="Courier damage…"
          triggerVariant="outline"
          title={`Decline ${number} as courier damage?`}
          description="Use this when the damage happened in the courier's hands after a proper handover. The Customer is told it is not covered, with our policy, and a Support Ticket opens so the team helps them raise it with the courier."
          confirm="Decline and open Ticket"
          busy="Saving…"
          run={async () => {
            const result = await declineAsCourierDamage(id);
            return result.ok && result.ticketError ? { ok: false as const, reason: result.ticketError } : result;
          }}
          successMessage={`${number} declined as courier damage. A Ticket is open to help the Customer.`}
        />
      )}
      {steps.includes("receive") && (
        <OrderActionDialog
          trigger="Mark goods received"
          title={`Mark goods received for ${number}?`}
          description="Confirm the returned goods have reached the store."
          confirm="Mark received"
          busy="Saving…"
          run={() => markReturnGoodsReceived(id)}
          successMessage={`${number} marked goods received.`}
        />
      )}
      {steps.includes("refund") && <RefundThroughXendit id={id} number={number} approvalId={refundApproved} context={refund} canIncludeFee />}
      {steps.includes("refund") && <RefundSteps id={id} number={number} approvalId={refundApproved} context={refund} canIncludeFee showRefunded={refundApproved ? showRefunded : undefined} />}
      {steps.includes("replace") && (
        <OrderActionDialog
          trigger="Send replacement"
          title={`Send a replacement for ${number}?`}
          description={stock?.state === "short" ? "Not enough stock right now; the store refuses until it is back." : "Creates a ₱0 Order linked to this one. It reserves stock and goes through Fulfilment like any Order."}
          confirm="Create Replacement Order"
          busy="Saving…"
          run={() => markReturnReplaced(id, ...withApproval(ready("return.replace")))}
          successMessage={`${number}: Replacement Order created.`}
        />
      )}
    </div>
  );
}
