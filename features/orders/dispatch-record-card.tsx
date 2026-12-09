"use client";

import { ExternalLink } from "lucide-react";
import { useOptimistic } from "react";

import { formatPesos } from "@/features/customer-profiles/format";
import { CARD, CARD_TITLE } from "@/features/tickets/ticket-detail";
import { OrderActionDialog } from "./action-dialog";
import { updateDispatchRecord } from "./actions";
import { CourierFields, useCourierForm } from "./courier-fields";
import type { CourierInput, DispatchRecord } from "./dispatch-record";
import { lalamoveStatusLabel } from "./fulfilment";
import { LalamoveSteps } from "./lalamove-steps";
import type { LalamoveBookingView } from "./orders";

/** What the edit dialog sends, shown on the card at once. An empty rider box clears that detail. */
function applied(record: DispatchRecord, input: CourierInput): DispatchRecord {
  const text = (value: string | undefined) => value?.trim() || null;
  return {
    courier: input.courier === "Grab" ? "Grab" : "Lalamove", trackingUrl: text(input.trackingUrl),
    rider: record.rider && { name: text(input.riderName), plate: text(input.riderPlate), phone: text(input.riderPhone) },
  };
}

function EditDispatch({ id, record, onOptimistic }: { id: number; record: DispatchRecord; onOptimistic: (input: CourierInput) => void }) {
  const form = useCourierForm({
    courier: record.courier, trackingUrl: record.trackingUrl ?? "",
    riderName: record.rider?.name ?? "", riderPlate: record.rider?.plate ?? "", riderPhone: record.rider?.phone ?? "",
  });
  return (
    <OrderActionDialog
      trigger="Edit dispatch details"
      triggerVariant="outline"
      triggerClassName="h-8 px-3 py-1.5 text-[13px] shadow-none"
      title={`Change the dispatch details of Order #${id}?`}
      description="Add or fix the courier, booking link or rider details. The Customer is not emailed again."
      confirm="Save changes"
      busy="Saving…"
      disabled={!form.valid}
      run={() => updateDispatchRecord(id, form.input)}
      onOptimistic={() => onOptimistic(form.input)}
      successMessage={`Dispatch details of Order #${id} saved.`}
    >
      <CourierFields form={form} idPrefix="edit-" />
    </OrderActionDialog>
  );
}

/** Lalamove's own booking of this Order, shown in the same card as the dispatch details. */
export interface DispatchLalamove {
  booking: LalamoveBookingView;
  /** The quote the Customer saw at checkout; shown only when it differs from what Lalamove charged. */
  quote?: number | null;
  /** While the booking is out, Lalamove's stage (Assigning … Delivered) heads the card. */
  live: boolean;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-[#6e6680]">{label}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

/** A long share link reads as one short line; the full address is the link itself and its tooltip. */
function TrackingLink({ url }: { url: string }) {
  return (
    <a href={url} title={url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 font-medium text-[#5b2a86] hover:underline">
      <span className="truncate">Open tracking</span>
      <ExternalLink aria-hidden className="size-3.5 shrink-0" />
    </a>
  );
}

/**
 * The booking Staff recorded at dispatch, with Lalamove's own booking beneath it in the same card. While the Order is
 * dispatched it can be edited; the change shows at once and rolls back with the reason if the server refuses. Rider
 * details arrive only for Staff and Managers.
 */
export function DispatchRecordCard({ orderId, record, editable, lalamove = null }: {
  orderId: number; record: DispatchRecord | null; editable: boolean; lalamove?: DispatchLalamove | null;
}) {
  const [shown, change] = useOptimistic(record, (current: DispatchRecord | null, input: CourierInput) => current && applied(current, input));
  const rider = shown?.rider;
  const riderKnown = rider && (rider.name || rider.phone || rider.plate);
  const booking = lalamove?.booking;
  // Lalamove's own rider, when Staff have not recorded one (or the viewer gets no recorded rider details).
  const lalamoveRider = booking?.driver ? [booking.driver.name, booking.driver.plate, booking.driver.phone].filter(Boolean).join(" · ") : "";
  const link = shown?.trackingUrl ?? booking?.shareLink ?? null;
  return (
    <section data-testid="dispatch-record" className={CARD}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={CARD_TITLE}>Dispatch</h2>
        {editable && record && <EditDispatch key={JSON.stringify(record)} id={orderId} record={record} onOptimistic={change} />}
      </div>
      {lalamove?.live && <LalamoveSteps status={booking?.status} className="justify-start" />}
      <dl className="space-y-1.5 text-sm text-[#1f1a2e]">
        <Row label="Courier">{shown?.courier ?? "Lalamove"}</Row>
        <Row label="Booking link">{link ? <TrackingLink url={link} /> : "No link yet"}</Row>
        {riderKnown ? (
          <>
            <Row label="Rider">{rider.name ?? "—"}</Row>
            <Row label="Rider contact">{rider.phone ?? "—"}</Row>
            <Row label="Plate no.">{rider.plate ?? "—"}</Row>
          </>
        ) : lalamoveRider ? (
          <Row label="Rider">{lalamoveRider}</Row>
        ) : rider !== undefined && rider !== null && (
          <Row label="Rider"><span className="text-[#6e6680]">Not assigned yet</span></Row>
        )}
      </dl>
      {booking && (
        <dl data-testid="lalamove-booking" className="space-y-1.5 border-t border-[#efedf3] pt-3 text-sm text-[#1f1a2e]">
          {/* While the booking is out the stage above already says where it is. */}
          {!lalamove?.live && <Row label="Lalamove status">{lalamoveStatusLabel(booking.status)}</Row>}
          <Row label="Lalamove fee">{formatPesos(booking.price)}</Row>
          {typeof lalamove?.quote === "number" && lalamove.quote !== booking.price && (
            <Row label="Quoted at checkout">{formatPesos(lalamove.quote)}</Row>
          )}
          <Row label="Booked by">{booking.bookedBy}</Row>
        </dl>
      )}
    </section>
  );
}
