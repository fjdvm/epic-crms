import { CheckCircle2, Circle, ExternalLink } from "lucide-react";

import { ZoomableImage } from "@/components/zoomable-image";
import { formatPesos } from "@/features/customer-profiles/format";
import { CARD, CARD_TITLE } from "@/features/tickets/ticket-detail";
import type { DeliveryRoute, LalamoveLive } from "@/lib/storefront";

import { PIN_COLORS } from "@/components/map/pin-colors";
import { STORE_PICKUP, type DeliveryDetail } from "./delivery-detail";
import { DeliveryMapPanel, RecordCash } from "./delivery-detail-client";
import { embeddableTrackingUrl } from "@/lib/couriers/embeddable";
import { lalamoveStatusLabel } from "./fulfilment";
import type { TransactionOrder } from "./transaction-detail";
import { OrderSummary } from "./transaction-detail-view";

const PH_TIME = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const at = (value: Date | string | null | undefined) => (value ? PH_TIME.format(new Date(value)) : null);

/** How long ago the rider's position was reported, in plain words. */
export function since(value: string | null, now: Date): string {
  if (!value) return "time unknown";
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

/** What Lalamove said happened, step by step, as far as the shop knows it. */
const PICKED_UP = new Set(["PICKED_UP", "COMPLETED"]);
const RIDER_ASSIGNED = new Set(["ON_GOING", "PICKED_UP", "COMPLETED"]);

/** A delivery Lalamove completed: delivered with Lalamove's proof, not a Staff photo. */
export function deliveredByLalamove(delivery: DeliveryDetail): boolean {
  return Boolean(delivery.deliveredAt && delivery.booking?.completedAt && !delivery.deliveryPhotoFileId);
}

function Steps({ delivery, live }: { delivery: DeliveryDetail; live: LalamoveLive | null }) {
  const status = live?.status ?? delivery.booking?.status ?? null;
  const byLalamove = deliveredByLalamove(delivery);
  const steps: { label: string; done: boolean; detail?: string | null }[] = [
    { label: "Packed", done: Boolean(delivery.packedAt) || ["preparing", "dispatched", "delivered", "received"].includes(delivery.status),
      detail: delivery.packedBy ? `${delivery.packedBy}${delivery.packedAt ? ` · ${at(delivery.packedAt)}` : ""}` : at(delivery.packedAt) },
    ...(delivery.booking ? [
      { label: "Lalamove booked", done: true, detail: `${delivery.booking.bookedBy} · ${at(delivery.booking.bookedAt)}` },
      { label: "Rider assigned", done: Boolean(status && RIDER_ASSIGNED.has(status)) || Boolean(delivery.rider) },
    ] : []),
    { label: "Out for delivery", done: ["dispatched", "delivered", "received"].includes(delivery.status), detail: at(delivery.dispatchedAt) },
    ...(delivery.booking ? [{ label: "Picked up by the rider", done: Boolean(status && PICKED_UP.has(status)) }] : []),
    { label: "Delivered", done: ["delivered", "received"].includes(delivery.status),
      detail: delivery.deliveredAt ? `${at(delivery.deliveredAt)}${byLalamove ? " · by Lalamove" : ""}` : null },
  ];
  return (
    <section className={CARD} aria-label="Delivery progress">
      <h2 className={CARD_TITLE}>Progress</h2>
      <ol className="space-y-2.5">
        {steps.map((step) => (
          <li key={step.label} className="flex items-start gap-2 text-sm">
            {step.done
              ? <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-[#1e6b3a]" />
              : <Circle aria-hidden className="mt-0.5 size-4 shrink-0 text-[#c9c2d6]" />}
            <span className="flex flex-col">
              <span className={step.done ? "text-[#1f1a2e]" : "text-[#6e6680]"}>{step.label}</span>
              {step.detail && <span className="text-xs text-[#6e6680]">{step.detail}</span>}
            </span>
          </li>
        ))}
      </ol>
      {delivery.failedOpen && <p className="text-sm font-medium text-[#9a3412]">A failed delivery is open. Handle it on the Order before it can be delivered.</p>}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <dt className="text-[#6e6680]">{label}</dt>
      <dd className="text-right text-[#1f1a2e]">{children}</dd>
    </div>
  );
}

function Courier({ delivery, live, lalamoveNote }: { delivery: DeliveryDetail; live: LalamoveLive | null; lalamoveNote: string | null }) {
  const rider = live?.rider ?? (delivery.rider ? { ...delivery.rider, photo: null, location: null } : null);
  const shareLink = live?.shareLink ?? delivery.booking?.shareLink ?? delivery.trackingUrl;
  return (
    <section className={CARD} aria-label="Courier">
      <div className="flex items-center justify-between gap-2">
        <h2 className={CARD_TITLE}>Courier</h2>
        {delivery.booking && (
          <span className="rounded-full bg-[#efe6f8] px-2 py-0.5 text-xs font-medium text-[#5b2a86]">
            {lalamoveStatusLabel(live?.status ?? delivery.booking.status)}
          </span>
        )}
      </div>
      <dl className="space-y-2">
        <Field label="Courier">{delivery.courier ?? (delivery.booking ? "Lalamove" : "Not booked yet")}</Field>
        <Field label="Booking">{delivery.booking ? "Booked in CREOMS" : delivery.courier ? "Manual link" : "—"}</Field>
        {delivery.booking && <Field label="Lalamove order">{delivery.booking.id}</Field>}
        {rider && <Field label="Rider">{[rider.name, rider.plate].filter(Boolean).join(" · ") || "—"}</Field>}
        {rider?.phone && <Field label="Rider phone"><a className="text-[#5b2a86] underline" href={`tel:${rider.phone}`}>{rider.phone}</a></Field>}
        {live?.distanceMeters != null && <Field label="Distance">{(live.distanceMeters / 1000).toFixed(1)} km</Field>}
        {delivery.booking && (
          <Field label="Price">
            {formatPesos(live?.priceInCentavos ?? delivery.booking.price)}
            {live?.checkoutQuoteInCentavos != null && live.checkoutQuoteInCentavos !== live.priceInCentavos && (
              <span className="block text-xs text-[#6e6680]">Customer paid {formatPesos(live.checkoutQuoteInCentavos)} at checkout</span>
            )}
          </Field>
        )}
      </dl>
      {shareLink && (
        <a href={shareLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-[#5b2a86] underline">
          Open the courier&apos;s tracking page <ExternalLink aria-hidden className="size-3.5" />
        </a>
      )}
      {lalamoveNote && <p className="text-xs text-[#6e6680]">{lalamoveNote}</p>}
    </section>
  );
}

function Proof({ delivery, live, photoUrl }: { delivery: DeliveryDetail; live: LalamoveLive | null; photoUrl: string | null | undefined }) {
  const lalamovePhoto = live?.podImageUrl ?? delivery.booking?.podImageUrl ?? null;
  // Lalamove's own record of the completed delivery, or the courier page Staff gave for a manual booking (owner's decision, 2026-12-06).
  const completed = delivery.booking?.completedAt ?? null;
  const page = delivery.deliveryProofUrl ?? (completed ? delivery.booking?.shareLink ?? null : null);
  return (
    <section className={CARD} aria-label="Proof of delivery">
      <h2 className={CARD_TITLE}>Proof of delivery</h2>
      {(completed || delivery.deliveryProofUrl) && delivery.deliveredAt && (
        <p className="text-sm text-[#1f1a2e]">Delivered {at(delivery.deliveredAt)}{completed && !delivery.deliveryProofUrl ? " · marked by Lalamove" : ""}</p>
      )}
      {page && (
        <a href={page} target="_blank" rel="noreferrer" className="text-sm font-medium text-[#5b2a86] underline-offset-2 hover:underline">
          {delivery.deliveryProofUrl ? "Courier's delivery page" : "Lalamove's delivery record"}
        </a>
      )}
      {photoUrl ? (
        <ZoomableImage src={photoUrl} alt={`Delivery photo for Order #${delivery.id}`} className="max-h-56 rounded-md border border-[#e6e1ee]" caption="Photo added by Staff" />
      ) : lalamovePhoto ? (
        <ZoomableImage src={lalamovePhoto} alt={`Lalamove proof of delivery for Order #${delivery.id}`} className="max-h-56 rounded-md border border-[#e6e1ee]" caption="Lalamove's proof of delivery" />
      ) : delivery.deliveryPhotoFileId ? (
        <p className="text-sm text-[#6e6680]">The Delivery photo could not be loaded. Reload to try again.</p>
      ) : page ? null : (
        <p className="text-sm text-[#6e6680]">{["delivered", "received"].includes(delivery.status) ? "No photo." : "Added when the Order is delivered."}</p>
      )}
    </section>
  );
}

function Cash({ delivery }: { delivery: DeliveryDetail }) {
  if (delivery.paymentMethod !== "cash-on-delivery") return null;
  const delivered = ["delivered", "received"].includes(delivery.status);
  return (
    <section className={CARD} aria-label="Cash on Delivery">
      <h2 className={CARD_TITLE}>Cash on Delivery</h2>
      <dl className="space-y-2"><Field label="To collect">{formatPesos(delivery.total)}</Field></dl>
      {delivery.cod ? (
        <p className="text-sm text-[#1e6b3a]">{formatPesos(delivery.cod.amount)} recorded{delivery.cod.by ? ` by ${delivery.cod.by}` : ""} · {at(delivery.cod.at)}</p>
      ) : delivered ? (
        <>
          <p className="text-sm text-[#8a5a00]">Lalamove delivered this Order. Record the cash once the rider hands it over.</p>
          <RecordCash orderId={delivery.id} total={delivery.total} />
        </>
      ) : (
        <p className="text-sm text-[#6e6680]">The rider collects it at the door.</p>
      )}
    </section>
  );
}

/** Lalamove statuses after which the booking is over; the shop's map shows instead of the live page. */
const ENDED = new Set(["COMPLETED", "CANCELED", "CANCELLED", "REJECTED", "EXPIRED"]);

/**
 * One delivery: the map on the left, and on the right the progress, courier, proof and cash. While a Lalamove booking is
 * under way the map is Lalamove's own live page, the only real-time rider position (Lalamove pushes none and CREOMS never
 * polls; owner's decision, 2026-12-02). Otherwise it is the shop's map with the road route. The page refreshes when the
 * storefront signals a change (BackgroundRefresh), so it switches by itself when the booking ends.
 * `live` is undefined while Lalamove is still being asked (the page shell shows at once), null when there is nothing live.
 */
export function DeliveryDetailView({ delivery, order = null, live, liveProblem, photoUrl, route }: {
  delivery: DeliveryDetail;
  /** The Order this delivery carries, with a link to it; null when it could not be read. */
  order?: TransactionOrder | null;
  live: LalamoveLive | null | undefined;
  liveProblem?: string | null;
  /** The shop-to-pin road route, read when Lalamove gives none (a manual booking, or Lalamove not answering; #842). */
  route?: DeliveryRoute | null;
  photoUrl: string | null | undefined;
  now: Date;
}) {
  const details = live ?? null;
  const riderAt = details?.rider?.location ?? null;
  const dropOffStop = details?.stops.at(-1);
  const dropOff = delivery.dropOff ?? (dropOffStop?.lat != null && dropOffStop.lng != null ? { lat: dropOffStop.lat, lng: dropOffStop.lng } : null);
  const done = ["delivered", "received"].includes(delivery.status);
  const courierStatus = details?.status ?? delivery.booking?.status ?? null;
  const liveMapUrl = delivery.courier === "Lalamove" && !done && !(courierStatus && ENDED.has(courierStatus))
    ? embeddableTrackingUrl(details?.shareLink ?? delivery.booking?.shareLink ?? null) : null;

  let note: string | null = null;
  if (delivery.booking) {
    if (live === undefined) note = "Asking Lalamove for the latest…";
    else if (liveProblem) note = `${liveProblem} Showing what the shop saved.`;
    else if (details && !details.live) note = "Lalamove could not be reached. Showing what the shop saved.";
  }
  const lalamoveNote = !delivery.booking && delivery.courier ? "Booked outside CREOMS: the live position is not available for manual bookings." : note;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,3fr)_minmax(340px,2fr)] gap-5">
      {/* The map's frame starts level with the first card on the right; its captions sit under it. */}
      <section aria-label="Map" className="flex min-h-0 flex-col gap-3">
        {/* The shop's map draws its own border; Lalamove's page gets the same one from this frame. */}
        <div className={liveMapUrl ? "min-h-0 flex-1 overflow-hidden rounded-xl border border-[#e6e1ee] bg-white" : "min-h-0 flex-1"}>
          {liveMapUrl ? (
            <iframe
              className="block h-full min-h-[320px] w-full border-0"
              referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-popups"
              src={liveMapUrl}
              title={`Live delivery map for Order #${delivery.id}`}
            />
          ) : (
            <DeliveryMapPanel
              label={`Map of the delivery of Order #${delivery.id}`}
              pins={{ pickup: STORE_PICKUP, dropOff, rider: done ? null : riderAt ? { lat: riderAt.lat, lng: riderAt.lng } : null, route: details?.route ?? route ?? null }}
            />
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-[#6e6680]">
          {liveMapUrl ? (
            <p>Live map from Lalamove, showing where the rider is now.</p>
          ) : (
            <ul className="flex flex-wrap gap-3">
              <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: PIN_COLORS.pickup }} />Shop (pickup)</li>
              <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: PIN_COLORS.dropOff }} />Customer (drop-off)</li>
              {delivery.booking && <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: PIN_COLORS.rider }} />Rider</li>}
            </ul>
          )}
          {!dropOff && <p>This Order has no checkout pin, so only the shop is on the map.</p>}
        </div>
        {delivery.address && <p className="shrink-0 text-sm text-[#1f1a2e]"><span className="text-[#6e6680]">Deliver to </span>{delivery.address}</p>}
      </section>
      <div className="min-h-0 space-y-5 overflow-y-auto pr-1">
        {delivery.status === "preparing" && delivery.booking?.noRiderAt && (
          <p role="note" aria-label="No rider" className="rounded-[10px] bg-[#fdf1d8] p-3 text-xs text-[#8a5a00]">
            Lalamove found no rider, so this Order is back in To ship. Book again or use a manual courier.
          </p>
        )}
        {order && <OrderSummary order={order} title="Order details" className={CARD} titleClassName={CARD_TITLE} />}
        <Steps delivery={delivery} live={details} />
        <Courier delivery={delivery} live={details} lalamoveNote={lalamoveNote} />
        <Proof delivery={delivery} live={details} photoUrl={photoUrl} />
        <Cash delivery={delivery} />
      </div>
    </div>
  );
}
