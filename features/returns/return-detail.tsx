import { BackButton } from "@/components/shared/back-button";
import Link from "next/link";
import type { ReactNode } from "react";

import { formatDate, formatPesos } from "@/features/customer-profiles/format";
import { orderLabel } from "@/features/customer-profiles/rules";
import { CARD, CARD_TITLE } from "@/features/tickets/ticket-detail";

import type { ApprovalView } from "@/features/approvals/view";
import type { ShopRole } from "@/lib/portal/roles";
import { ProofReadFindings } from "@/features/orders/proof-read-view";
import type { ProofReadView } from "@/features/orders/proof-read";
import { EmailNotSent } from "@/features/orders/email-not-sent";
import { InspectReturn } from "./inspect-return";
import { OptimisticReturn, ReturnStatusPill, type SavedProof } from "./optimistic-status";
import { correctRefundReading, proceedDespiteRefundFlag } from "./refund-proof-actions";
import { refundMethodLabel, returnLabel } from "./refund-record";
import { RefundDestinationCard } from "./refund-destination-card";
import { mayChangeDestination } from "./refund-destination";
import { RefundWindow } from "./refund-window";
import { ReturnActions } from "./return-actions";
import { ReturnFlagNotes } from "./return-flag-notes";
import type { ReturnFlag } from "./return-flags";
import type { ReplacementStock } from "./replacement-stock";
import type { ReturnDetail } from "./returns";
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

/** The details Staff saved with the proof, shown until the Return is marked Refunded. */
function SavedProofDetails({ proof }: { proof: SavedProof | null }) {
  if (!proof) return null;

  return (
    <dl className="space-y-1 text-sm text-[#1f1a2e]">
      <div className="flex justify-between gap-3"><dt>Amount sent</dt><dd>{formatPesos(proof.amountInCentavos)}</dd></div>
      <div className="flex justify-between gap-3"><dt>Sent by</dt><dd>{refundMethodLabel(proof.method)}</dd></div>
      <div className="flex justify-between gap-3"><dt>Date</dt><dd>{proof.refundedOn}</dd></div>
      <div className="flex justify-between gap-3"><dt>Reference</dt><dd className="break-all text-right">{proof.reference}</dd></div>
      <p className="text-xs text-[#6e6680]">Saved, not marked Refunded yet. Check the findings below, then mark the Return refunded.</p>
    </dl>
  );
}

function goodsLine(detail: ReturnDetail): string | null {
  if (detail.goodsRequired === null) return null;

  return detail.goodsRequired ? "The goods must come back." : "The goods do not need to come back.";
}

const COLUMN = "min-h-0 space-y-5 overflow-y-auto";

/** One Return with everything Staff need to decide it, and the steps its status allows. */
export function ReturnDetailView({
  detail,
  imageUrls,
  deliveryPhotoUrl,
  videoUrl,
  refundProofUrl,
  refundRead,
  savedProof = null,
  role,
  requests,
  windowRequest,
  destinationRequest,
  flags,
  flagExplanations,
  stock,
}: {
  detail: ReturnDetail;
  /** Whether a replacement can be sent from stock; read only while a replacement may still be chosen or sent. */
  stock?: ReplacementStock;
  imageUrls: ImageUrls;
  /** Null when the Delivery photo exists but could not be reached; undefined when the Order has none. */
  deliveryPhotoUrl?: string | null;
  /** Null when the evidence video exists but could not be reached. */
  videoUrl?: string | null;
  /** Null when the refund proof exists but could not be reached. */
  refundProofUrl?: string | null;
  /** The Proof reader's stored result for the refund proof (#614); display only. */
  refundRead?: ProofReadView | null;
  /** The refund proof and details Staff saved before marking the Return Refunded, with what still needs settling (#615). */
  savedProof?: SavedProof | null;
  role?: ShopRole | null;
  requests?: ApprovalView[];
  /** The Staff request to extend this Order's Refund window, if any. */
  windowRequest?: ApprovalView;
  /** The Staff request to change this Return's Refund destination, if any. */
  destinationRequest?: ApprovalView;
  /** Why this Return is flagged, for Staff to double-check. Nothing here blocks the Return. */
  flags?: ReturnFlag[];
  /** Kept explanations by rule, for Managers and Admin; absent for Staff. */
  flagExplanations?: Partial<Record<ReturnFlag["rule"], string>>;
}) {
  const goods = goodsLine(detail);

  return (
    <OptimisticReturn status={detail.status}>
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <div className="shrink-0 space-y-2">
        <BackButton href="/returns" label="Returns" />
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
            inWindow={detail.refundWindowEndsAt !== null && detail.requestedAt < detail.refundWindowEndsAt}
            stock={stock}
            reasonLabel={orderLabel(detail.reason)}
            label={{ batchCode: detail.batchCode ?? null, expiryDate: detail.expiryDate ?? null }}
            refund={{ customerName: detail.customer.name, amount: detail.amount, paymentMethod: detail.paymentMethod, destinationMethod: detail.refundDestination?.method ?? null, saved: savedProof, deliveryFee: detail.deliveryFeeRefundable ? detail.orderDeliveryFee : 0, items: detail.items.map((item) => ({ name: `${item.product} · ${item.size}`, quantity: item.quantity })) }}
          />
        </div>
      </div>

      {detail.emailFailures && detail.emailFailures.length > 0 && (
        <div className="shrink-0"><EmailNotSent orderId={detail.orderId} failures={detail.emailFailures} role={role} /></div>
      )}

      {/* The page never grows: each column scrolls on its own. */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-5">
        <section aria-label="Return and goods" tabIndex={0} className={COLUMN}>
          {flags && flags.length > 0 && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Flags</h2>
              <ReturnFlagNotes flags={flags} explain={{ returnId: detail.id, canExplain: role === "manager", kept: flagExplanations ?? {} }} />
              <p className="text-xs text-[#6e6680]">Flags are a prompt to double-check. They never block or decline a Return.</p>
            </section>
          )}

          <section className={CARD}>
            <h2 className={CARD_TITLE}>Reason</h2>
            <dl className="space-y-2 text-sm text-[#1f1a2e]">
              <Row label="Reason"><span className="font-medium">{orderLabel(detail.reason)}</span></Row>
              <Row label="Customer preferred">{orderLabel(detail.preferredResolution)}</Row>
              {detail.finalResolution && <Row label="Staff decided">{orderLabel(detail.finalResolution)}</Row>}
              {goods && <Row label="Goods">{goods}</Row>}
              {(detail.batchCode || detail.expiryDate) && (
                <Row label="Label">Batch code {detail.batchCode ?? "–"} · expires {detail.expiryDate ?? "–"}</Row>
              )}
            </dl>
            <p className="whitespace-pre-wrap rounded-lg bg-[#faf9fc] px-3 py-2.5 text-sm text-[#1f1a2e]">{detail.note || "No note."}</p>
            {detail.declineReason && (
              <p className="text-sm text-[#9a3412]">Declined: {detail.declineReason}</p>
            )}
          </section>

          {detail.items.length > 0 && ["goods received", "refunded", "replaced"].includes(detail.status) && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Inspect what came back</h2>
              <InspectReturn id={detail.id} number={detail.number} status={detail.status} items={detail.items} role={role} requests={requests} />
            </section>
          )}

          <section className={CARD}>
            <h2 className={CARD_TITLE}>Items</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-[#1f1a2e]">
                <thead>
                  <tr className="text-left text-xs text-[#6e6680]">
                    <th className="py-1 font-medium">Product</th>
                    <th className="py-1 font-medium">Size</th>
                    <th className="py-1 text-right font-medium">Qty</th>
                    <th className="py-1 text-right font-medium">Price</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item) => (
                    <tr key={item.orderLineId} className="border-t border-[#efebf4]">
                      <td className="py-2">{item.product}</td>
                      <td className="py-2">{item.size}</td>
                      <td className="py-2 text-right">{item.quantity}</td>
                      <td className="py-2 text-right">{formatPesos(item.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="ml-auto w-full max-w-[20rem] space-y-1 border-t border-[#efebf4] pt-3 text-sm text-[#1f1a2e]">
              <div className="flex justify-between">
                <dt>Items</dt>
                <dd>{formatPesos(detail.amount)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Delivery fee</dt>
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

          {detail.refundRecord && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Refund sent</h2>
              <dl className="space-y-1 text-sm text-[#1f1a2e]">
                <div className="flex justify-between gap-3"><dt>Amount</dt><dd>{formatPesos(detail.refundRecord.amountInCentavos)}</dd></div>
                <div className="flex justify-between gap-3"><dt>Sent by</dt><dd>{refundMethodLabel(detail.refundRecord.method)}</dd></div>
                <div className="flex justify-between gap-3"><dt>Date</dt><dd>{formatDate(new Date(`${detail.refundRecord.refundedOn}T00:00:00+08:00`))}</dd></div>
                <div className="flex justify-between gap-3"><dt>Reference</dt><dd className="break-all text-right">{detail.refundRecord.reference}</dd></div>
              </dl>
            </section>
          )}

          {(detail.refundProofFileId || savedProof) && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Refund proof</h2>
              <Photo url={refundProofUrl ?? null} alt={`Refund proof for ${detail.number}`} />
              {!detail.refundRecord && <SavedProofDetails proof={savedProof} />}
              <ProofReadFindings read={refundRead} role={role ?? null} subject="refund"
                changes={savedProof && detail.status !== "refunded" ? { correct: correctRefundReading.bind(null, detail.id), proceed: proceedDespiteRefundFlag.bind(null, detail.id) } : undefined} />
            </section>
          )}
        </section>

        <section aria-label="Order and history" tabIndex={0} className={COLUMN}>
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Order</h2>
            <dl className="space-y-1 text-sm text-[#1f1a2e]">
              <div className="flex justify-between">
                <dt className="text-[#6e6680]">Payment method</dt>
                <dd>{orderLabel(detail.paymentMethod)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#6e6680]">Customer</dt>
                <dd>
                  {detail.customer.deleted ? (
                    <span data-testid="deleted-customer-tag" className="font-medium text-[#6e6680]">{detail.customer.name}</span>
                  ) : (
                    <Link href={`/customer-profiles/${detail.customer.id}`} className="font-medium text-[#5b2a86]">
                      {detail.customer.name}
                    </Link>
                  )}
                </dd>
              </div>
            </dl>
          </section>

          {(detail.preferredResolution === "refund" || detail.finalResolution === "refund") && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Refund destination</h2>
              <RefundDestinationCard returnId={detail.id} destination={detail.refundDestination} locked={detail.refundDestinationLocked}
                canReveal={detail.finalResolution === "refund" && (detail.status === "goods received" || (detail.status === "approved" && detail.goodsRequired === false))}
                canChange={mayChangeDestination(detail.status, detail.finalResolution)} role={role} request={destinationRequest} />
            </section>
          )}

          <section className={CARD}>
            <h2 className={CARD_TITLE}>Refund window</h2>
            <RefundWindow orderId={detail.orderId} endsAt={detail.refundWindowEndsAt?.toISOString() ?? null}
              extended={detail.refundWindowExtendedAt !== null} delivered={detail.orderStatus === "delivered"} role={role} request={windowRequest} />
          </section>

          {detail.replacementOrderId && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Replacement Order</h2>
              <p className="text-sm text-[#1f1a2e]">
                <Link href={`/orders/${detail.replacementOrderId}`} className="font-medium text-[#5b2a86]">Order #{detail.replacementOrderId}</Link>
                {" "}· ₱0, packed and dispatched like any Order. The shop pays the courier.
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
                  <p className="font-medium">{returnLabel(step.status)}</p>
                  <p className="text-xs text-[#6e6680]">
                    {step.actor.name}
                    {step.actor.type === "customer" ? " (Customer)" : ""} · {dateTime(step.at)}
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
