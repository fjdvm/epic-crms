import type { RefundAccount } from "./refund-account-view";
import { BackButton } from "@/components/shared/back-button";
import Link from "next/link";
import type { ReactNode } from "react";

import { formatDate, formatPesos } from "@/features/customer-profiles/format";
import { orderLabel } from "@/features/customer-profiles/rules";
import { CARD, CARD_TITLE } from "@/features/tickets/ticket-detail";

import type { ApprovalView } from "@/features/approvals/view";
import type { ShopRole } from "@/lib/portal/roles";
import { EmailNotSent } from "@/features/orders/email-not-sent";
import { InspectReturn } from "./inspect-return";
import { OptimisticReturn, ReturnStatusPill } from "./optimistic-status";
import { refundMethodLabel, returnLabel } from "./refund-record";
import { RefundDestinationCard } from "./refund-destination-card";
import { mayChangeDestination } from "./refund-destination";
import { ReturnActions } from "./return-actions";
import { ReturnFlagNotes } from "./return-flag-notes";
import { ReturnLotsSection } from "./return-lots-section";
import type { ReturnFlag } from "./return-flags";
import { lotCheckRejected, type ReturnDetail } from "./returns";
import { ZoomableImage } from "@/components/zoomable-image";

/** A short-lived address per image, null when that image exists but could not be reached. */
export type ImageUrls = (string | null)[];

const time = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" });
const dateTime = (date: Date) => `${formatDate(date)}, ${time.format(date)}`;

/** An image; as a `tile` it fills an even Evidence tile, cropped, and still opens full size. */
function Photo({ url, alt, tile = false }: { url: string | null; alt: string; tile?: boolean }) {
  if (!url) return <Empty>This image could not be loaded. Reload to try again.</Empty>;

  return <ZoomableImage src={url} alt={alt} className={tile ? "h-40 w-full rounded-md border border-[#e6e1ee] object-cover" : "max-h-64 rounded-md border border-[#e6e1ee]"} />;
}

/** One labelled piece of evidence, the same size as its neighbours. */
function Tile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <figure className="min-w-0 space-y-1.5">
      <figcaption className="text-xs font-medium text-[#6e6680]">{label}</figcaption>
      {children}
    </figure>
  );
}

/** What a tile says when it has nothing to show, in a box the size of a picture. */
function Empty({ children }: { children: ReactNode }) {
  return <p className="flex h-40 items-center justify-center rounded-md border border-dashed border-[#e6e1ee] bg-[#faf9fc] px-3 text-center text-sm text-[#6e6680]">{children}</p>;
}

/** A label on the left and its value on the right, as on the Order card. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-[#6e6680]">{label}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

/**
 * One line for the outcome. Returns are refund-only since 2026-12-06, so an undecided Return reads Refund whatever an
 * older request preferred; a decided one shows its decision (an old Replaced Return keeps Replacement as history).
 */
function resolutionLine(detail: ReturnDetail): string {
  return detail.finalResolution ? orderLabel(detail.finalResolution) : orderLabel("refund");
}

function goodsLine(detail: ReturnDetail): string | null {
  if (detail.goodsRequired === null) return null;

  return detail.goodsRequired ? "The goods must come back." : "The goods do not need to come back.";
}

/** Each column scrolls on its own; the gutter keeps the scrollbar off the cards' edge. */
const COLUMN = "min-h-0 space-y-5 overflow-y-auto pr-1 [scrollbar-gutter:stable]";

/** One Return with everything Staff need to decide it, and the steps its status allows. */
export function ReturnDetailView({
  detail,
  imageUrls,
  deliveryPhotoUrl,
  videoUrl,
  refundProofUrl,
  refundAccount = null,
  role,
  requests,
  destinationRequest,
  flags,
  flagExplanations,
}: {
  detail: ReturnDetail;
  imageUrls: ImageUrls;
  /** Null when the Delivery photo exists but could not be reached; undefined when the Order has none. */
  deliveryPhotoUrl?: string | null;
  /** Null when the evidence video exists but could not be reached. */
  videoUrl?: string | null;
  /** The proof kept with a refund recorded by hand before Xendit; null when it exists but could not be reached. */
  refundProofUrl?: string | null;
  /** Where a Manager sends the refund by hand, in full (2026-12-13); null for Staff. */
  refundAccount?: RefundAccount | null;
  role?: ShopRole | null;
  requests?: ApprovalView[];
  /** The Staff request to change this Return's Refund destination, if any. */
  destinationRequest?: ApprovalView;
  /** Why this Return is flagged, for Staff to double-check. Nothing here blocks the Return. */
  flags?: ReturnFlag[];
  /** Kept explanations by rule, for Managers and Admin; absent for Staff. */
  flagExplanations?: Partial<Record<ReturnFlag["rule"], string>>;
}) {
  const goods = goodsLine(detail);
  const inWindow = detail.refundWindowEndsAt !== null && detail.requestedAt < detail.refundWindowEndsAt;

  return (
    <OptimisticReturn status={detail.status}>
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <div className="shrink-0 space-y-2">
        <BackButton href="/refund-requests" label="Refund requests" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">{detail.number}</h1>
              <ReturnStatusPill status={detail.status} goodsRequired={detail.goodsRequired} replacement={detail.replacement} />
            </div>
            <p className="text-sm leading-[normal] text-[#6e6680]">
              Requested {formatDate(detail.requestedAt)} · Order{" "}
              <Link href={`/orders/${detail.orderId}`} className="text-[#5b2a86]">
                #{detail.orderId}
              </Link>
            </p>
          </div>
          <ReturnActions
            id={detail.id}
            number={detail.number}
            status={detail.status}
            goodsRequired={detail.goodsRequired}
            preferredResolution={detail.preferredResolution}
            finalResolution={detail.finalResolution}
            role={role}
            requests={requests}
            inWindow={inWindow}
            reasonLabel={orderLabel(detail.reason)}
            lotCheckRejected={lotCheckRejected(detail)}
            label={{ batchCode: detail.items.map((item) => item.lotCode).filter(Boolean).join(", ") || (detail.batchCode ?? null), expiryDate: detail.expiryDate ?? null }}
            refund={{ customerName: detail.customer.name, amount: detail.amount, paymentMethod: detail.paymentMethod, deliveryFee: detail.deliveryFeeRefundable ? detail.orderDeliveryFee : 0, items: detail.items.map((item) => ({ name: `${item.product} · ${item.size}`, quantity: item.quantity })), account: refundAccount }}
          />
        </div>
      </div>

      {detail.emailFailures && detail.emailFailures.length > 0 && (
        <div className="shrink-0"><EmailNotSent orderId={detail.orderId} failures={detail.emailFailures} role={role} /></div>
      )}

      {/* The page never grows: each column scrolls on its own. */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-5">
        <section aria-label="Return and goods" tabIndex={0} className={COLUMN}>
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Items</h2>
            <InspectReturn id={detail.id} number={detail.number} status={detail.status} items={detail.items} role={role} requests={requests} />
            <dl className="ml-auto w-full max-w-[20rem] space-y-1 text-sm text-[#1f1a2e]">
              <div className="flex justify-between">
                <dt className="text-[#6e6680]">Items</dt>
                <dd>{formatPesos(detail.amount)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#6e6680]">Delivery fee</dt>
                <dd>{formatPesos(detail.deliveryFeeRefunded)}</dd>
              </div>
              {detail.deliveryFeeRefundable && detail.deliveryFeeRefunded === 0 && (
                <p className="text-xs text-[#6e6680]">Not included. A Manager may add the {formatPesos(detail.orderDeliveryFee)} Delivery fee when the refund is issued.</p>
              )}
              <div className="flex justify-between font-medium">
                <dt>Refund amount</dt>
                <dd>{formatPesos(detail.amount + detail.deliveryFeeRefunded)}</dd>
              </div>
            </dl>
          </section>

          <section className={CARD}>
            <h2 className={CARD_TITLE}>Reason</h2>
            <dl className="space-y-2 text-sm text-[#1f1a2e]">
              <Row label="Reason"><span className="font-medium">{orderLabel(detail.reason)}</span></Row>
              <Row label="Resolution">{resolutionLine(detail)}</Row>
              {goods && <Row label="Goods">{goods}</Row>}
              {detail.expiryDate && (
                <Row label="Expiry date">{formatDate(new Date(`${detail.expiryDate}T00:00:00+08:00`))} (as the Customer read it)</Row>
              )}
              <Row label="Refund window">
                {detail.refundWindowEndsAt
                  ? `${inWindow ? "✓ Requested within it" : "✗ Requested after it closed"} · until ${dateTime(detail.refundWindowEndsAt)}`
                  : "No delivery, so no window"}
              </Row>
            </dl>
            <p className="whitespace-pre-wrap rounded-lg bg-[#faf9fc] px-3 py-2.5 text-sm text-[#1f1a2e]">{detail.note || "No note."}</p>
            {detail.declineReason && (
              <p className="text-sm text-[#9a3412]">
                {detail.history.some((step) => step.status === "declined" && step.actor.type === "system")
                  ? "Rejected automatically by the Lot check: "
                  : "Declined: "}
                {detail.declineReason}
              </p>
            )}
          </section>

          {flags && flags.length > 0 && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Flags</h2>
              <ReturnFlagNotes flags={flags} explain={{ returnId: detail.id, canExplain: role === "manager", kept: flagExplanations ?? {} }} />
              <p className="text-xs text-[#6e6680]">Flags are a prompt to double-check. They never block or decline a Return.</p>
            </section>
          )}

          {/* What the Customer sent and what the courier left, side by side as even tiles. */}
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Evidence</h2>
            <div className="grid grid-cols-3 gap-4">
              {detail.images.length === 0 ? (
                <Tile label="Defect images"><Empty>No images.</Empty></Tile>
              ) : (
                detail.images.map((image, i) => (
                  <Tile key={image.fileId} label={detail.images.length > 1 ? `Defect image ${i + 1}` : "Defect image"}>
                    <Photo url={imageUrls[i] ?? null} alt={`Defect image ${i + 1} for ${detail.number}`} tile />
                  </Tile>
                ))
              )}
              <Tile label="Video">
                {!detail.videoFileId ? (
                  <Empty>No video.</Empty>
                ) : videoUrl ? (
                  <video src={videoUrl} controls className="h-40 w-full rounded-md border border-[#e6e1ee] bg-black object-contain" />
                ) : (
                  <Empty>The video could not be loaded. Reload to try again.</Empty>
                )}
              </Tile>
              <Tile label="Delivery photo">
                {deliveryPhotoUrl === undefined ? (
                  <Empty>{detail.deliveryPhotoRemovedAt ? "The Delivery photo was removed." : "No photo"}</Empty>
                ) : (
                  <Photo url={deliveryPhotoUrl} alt={`Delivery photo for Order #${detail.orderId}`} tile />
                )}
              </Tile>
            </div>
          </section>

          {(detail.refundRecord || detail.refundProofFileId) && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Refund sent</h2>
              {detail.refundRecord && (
                <dl className="space-y-2 text-sm text-[#1f1a2e]">
                  <Row label="Amount">{formatPesos(detail.refundRecord.amountInCentavos)}</Row>
                  <Row label="Sent by">{refundMethodLabel(detail.refundRecord.method)}</Row>
                  <Row label="Date">{formatDate(new Date(`${detail.refundRecord.refundedOn}T00:00:00+08:00`))}</Row>
                  <Row label="Reference"><span className="break-all">{detail.refundRecord.reference}</span></Row>
                </dl>
              )}
              {detail.refundProofFileId && <Photo url={refundProofUrl ?? null} alt={`Refund proof for ${detail.number}`} />}
            </section>
          )}
        </section>

        <section aria-label="Order and history" tabIndex={0} className={COLUMN}>
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Lot codes</h2>
            <ReturnLotsSection id={detail.id} status={detail.status} items={detail.items} role={role} />
          </section>

          <section className={CARD}>
            <h2 className={CARD_TITLE}>Order</h2>
            <dl className="space-y-2 text-sm text-[#1f1a2e]">
              <Row label="Payment method">{orderLabel(detail.paymentMethod)}</Row>
              <Row label="Customer">
                {detail.customer.deleted ? (
                  <span data-testid="deleted-customer-tag" className="font-medium text-[#6e6680]">{detail.customer.name}</span>
                ) : (
                  <Link href={`/customer-profiles/${detail.customer.id}`} className="font-medium text-[#5b2a86]">
                    {detail.customer.name}
                  </Link>
                )}
              </Row>
            </dl>
          </section>

          {(detail.preferredResolution === "refund" || detail.finalResolution === "refund") && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Refund destination</h2>
              <RefundDestinationCard returnId={detail.id} destination={detail.refundDestination} locked={detail.refundDestinationLocked}
                canChange={mayChangeDestination(detail.status, detail.finalResolution)} role={role} request={destinationRequest} />
            </section>
          )}

          {detail.replacementOrderId && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Replacement Order</h2>
              <p className="text-sm text-[#1f1a2e]">
                <Link href={`/orders/${detail.replacementOrderId}`} className="font-medium text-[#5b2a86]">Order #{detail.replacementOrderId}</Link>
                {" "}· ₱0.00, packed and dispatched like any Order. The shop pays the courier.
              </p>
              {detail.replacement && (
                <p className="text-sm text-[#6e6680]">
                  {detail.replacement.status === "delivered" || detail.replacement.status === "received"
                    ? "Delivered to the Customer, so this Return is Completed."
                    : detail.replacement.status === "cancelled"
                      ? "The Replacement Order was cancelled. A Manager decides what happens next."
                      : `Now ${detail.replacement.status}. The Return is Completed once it is delivered.`}
                </p>
              )}
            </section>
          )}


          <section className={CARD}>
            <h2 className={CARD_TITLE}>History</h2>
            <ol className="space-y-3 text-sm text-[#1f1a2e]">
              {detail.history.map((step, i) => (
                <li key={i} className="space-y-0.5">
                  <p className="font-medium">{step.status === "requested" && step.actor.type === "staff" ? "Reopened for review" : returnLabel(step.status)}</p>
                  <p className="text-xs text-[#6e6680]">
                    {step.actor.name}
                    {step.actor.type === "customer" ? " (Customer)" : step.actor.type === "system" ? " (automatic)" : ""} · {dateTime(step.at)}
                  </p>
                  {step.note && <p className="text-xs text-[#6e6680]">{step.note}</p>}
                </li>
              ))}
            </ol>
          </section>
        </section>
      </div>
    </div>
    </OptimisticReturn>
  );
}
