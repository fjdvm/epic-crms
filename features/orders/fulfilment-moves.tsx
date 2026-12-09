"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";
import { NumericInput } from "@/components/ui/numeric-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { requiredMark } from "@/lib/required";
import { cn } from "@/lib/utils";

import { OrderActionDialog } from "./action-dialog";
import { LalamoveSteps } from "./lalamove-steps";
import { bookLalamoveAndDispatch, deliverOrder, dispatchOrder, startPreparing } from "./actions";
import { CourierFields, useCourierForm } from "./courier-fields";
import { LINK_MAX, linkProblem, RIDER_NOTE_MAX } from "./dispatch-record";
import { formatPesos } from "@/features/customer-profiles/format";
import { readyToPrepare } from "./fulfilment";

/** The status an Order shows at once after Staff confirm a move. */
export type MoveStatus = "preparing" | "dispatched" | "delivered";

/** What Staff typed as pesos, in centavos; NaN when it is not an amount. */
function centavosOf(text: string): number {
  const clean = text.replace(/[₱,\s]/g, "");
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : Number.NaN;
}

/**
 * A Cash on Delivery Order's completion records the cash collected in the same save. It is pre-filled with the saved
 * total; any other amount is refused by the server with the reason.
 */
function CollectedAmount({ move, total, value, onChange }: { move: string; total: number; value: string; onChange: (value: string) => void }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[13px] font-medium text-foreground">{move}</p>
      <Label required htmlFor="collected-amount" className="text-[13px] font-medium text-foreground">Payment collected (₱)</Label>
      <NumericInput id="collected-amount" aria-required kind="peso" autoComplete="off" value={value} onChange={e => onChange(e.target.value)} />
      <p className="text-xs text-[#71717a]">Order total {formatPesos(total)}. Recorded as Payment collected with your name and the time.</p>
    </div>
  );
}

/** Each phase's button has its own colour: brand purple to pack, blue to dispatch, green to deliver. */
const PACK_COLOUR = "bg-primary hover:bg-primary/90";
const DISPATCH_COLOUR = "bg-[#1d4ed8] hover:bg-[#1e40af]";
const DELIVER_COLOUR = "bg-[#15803d] hover:bg-[#166534]";

/** The solid colour of each move's button, for a board card that shows its own label. */
export const MOVE_COLOUR: Record<MoveStatus, string> = {
  preparing: PACK_COLOUR,
  dispatched: DISPATCH_COLOUR,
  delivered: DELIVER_COLOUR,
};

/** Lets the board open a move's dialog when a card is dropped. */
type DialogControl = { open?: boolean; onOpenChange?: (open: boolean) => void };

/**
 * The page's button. `triggerLabel` replaces the move's own words (the Orders page shows the Order's current status
 * instead), and then the phase colour is left to `triggerClassName`.
 */
type Trigger = {
  triggerClassName?: string; triggerLabel?: React.ReactNode; triggerVariant?: "default" | "ghost";
  /** The Order's last move is still being saved: the button spins and cannot be pressed until it settles. */
  triggerBusy?: boolean;
};

const totalText = (total: number) => (total / 100).toFixed(2);

const DELIVERY_LINK_REASON = "Paste the courier's delivery page as a web address starting with https://.";

/**
 * Marking an Order delivered by hand uses the courier's link as its proof (owner's decision, 2026-12-06): no photo is
 * uploaded. The booking share link Staff gave at dispatch (`savedLink`) is that proof, so the dialog does not ask for it
 * again (owner's decision, 2026-12-09). Only an old Order dispatched without a link shows the box to paste one.
 */
function MarkDelivered({ id, cod, total, savedLink, triggerClassName, triggerLabel, triggerVariant, onMove, ...control }: DialogControl & Trigger & { id: number; cod: boolean; total: number; savedLink?: string | null; onMove?: (status: MoveStatus) => void }) {
  const dispatchLink = savedLink?.trim() && !linkProblem(savedLink.trim()) ? savedLink.trim() : null;
  const [link, setLink] = useState("");
  const [collected, setCollected] = useState(totalText(total));
  const linkError = !dispatchLink && link.trim() && linkProblem(link) ? DELIVERY_LINK_REASON : null;
  const proofReady = dispatchLink !== null || (link.trim() !== "" && !linkError);

  return (
    <OrderActionDialog
      {...control}
      trigger={triggerLabel ?? "Mark as delivered"}
      triggerVariant={triggerVariant}
      triggerClassName={cn(triggerLabel === undefined && DELIVER_COLOUR, triggerClassName)}
      title={`Mark Order #${id} as delivered?`}
      description={dispatchLink
        ? "The store records the delivery time now and emails the Customer, with the courier link from dispatch as the proof of delivery."
        : "The store records the delivery time now and emails the Customer, with this link as the proof of delivery."}
      confirm="Mark as delivered"
      busy="Marking delivered…"
      disabled={!proofReady || (cod && Number.isNaN(centavosOf(collected)))}
      run={() => deliverOrder(id, dispatchLink ? undefined : link.trim(), cod ? centavosOf(collected) : undefined)}
      onOptimistic={onMove && (() => onMove("delivered"))}
      successMessage={`Order #${id} delivered.`}
    >
      {dispatchLink ? (
        <div className="space-y-1">
          <p className="text-[13px] font-medium text-foreground">Proof of delivery</p>
          <a href={dispatchLink} target="_blank" rel="noopener noreferrer" className="block truncate text-xs text-primary underline-offset-2 hover:underline">{dispatchLink}</a>
          <p className="text-xs text-[#71717a]">The courier link from dispatch. The Customer gets it as the proof.</p>
        </div>
      ) : <div className="space-y-1.5">
        <Label required htmlFor="delivery-proof-link" className="text-[13px] font-medium text-foreground">Courier&apos;s delivery link</Label>
        <Input id="delivery-proof-link" aria-required type="url" autoComplete="off" placeholder="https://…" maxLength={LINK_MAX + 1} value={link}
          onChange={e => setLink(e.target.value)} aria-invalid={linkError ? true : undefined} />
        {linkError ? <p role="alert" className="text-xs text-[#dc2626]">{linkError}</p>
          : <p className="text-xs text-[#71717a]">The Lalamove or Grab page that shows the completed delivery. The Customer gets it as the proof.</p>}
      </div>}
      {cod && <CollectedAmount move="To receive → Completed" total={total} value={collected} onChange={setCollected} />}
      {/* The Figma dialog's Feedback request row; the storefront always schedules it, so there is no toggle. */}
      <div className="space-y-1">
        <p className="font-medium text-foreground">Send Feedback request in 2 days</p>
        <p className="text-xs text-[#71717a]">Scheduled automatically by the store.</p>
      </div>
    </OrderActionDialog>
  );
}

/**
 * A Delivery Order booked by hand needs the courier, the booking's https share link and the rider's name, contact and plate no.
 * Dispatching shows the move at once and rolls back with the reason if the server refuses.
 */
type BookingMode = "lalamove" | "manual";

function DispatchDelivery({ id, triggerClassName, triggerLabel, triggerVariant, onMove, ...control }: DialogControl & Trigger & { id: number; onMove?: (status: MoveStatus) => void }) {
  const form = useCourierForm();
  const [mode, setMode] = useState<BookingMode>("lalamove");
  const [note, setNote] = useState("");
  const booking = mode === "lalamove";

  return (
    <OrderActionDialog
      {...control}
      trigger={triggerLabel ?? "Mark as dispatched"}
      triggerVariant={triggerVariant}
      triggerClassName={cn(triggerLabel === undefined && DISPATCH_COLOUR, triggerClassName)}
      title={`Mark Order #${id} as dispatched?`}
      description="Book Lalamove here, or record a booking you made yourself. The Customer is emailed once, with the tracking link. After dispatch, only a Manager can cancel it."
      confirm={booking ? "Book Lalamove and dispatch" : "Mark as dispatched"}
      busy={booking ? "Booking Lalamove…" : "Dispatching…"}
      disabled={!booking && !form.valid}
      run={() => booking ? bookLalamoveAndDispatch(id, note.trim() || undefined) : dispatchOrder(id, form.input)}
      // Booking a rider is an outside effect: it waits for Lalamove instead of showing the move at once.
      onOptimistic={booking ? undefined : onMove && (() => onMove("dispatched"))}
      successMessage={booking ? `Lalamove booked. Order #${id} dispatched.` : `Order #${id} dispatched.`}
    >
      <p id="booking-mode" className="text-[13px] font-medium text-foreground">How is the rider booked?</p>
      <ToggleGroup type="single" variant="chip" aria-labelledby="booking-mode" value={mode} onValueChange={(value) => { if (value) setMode(value as BookingMode); }} className="gap-2">
        <ToggleGroupItem value="lalamove" className="flex-1 text-[13px]">Book Lalamove now</ToggleGroupItem>
        <ToggleGroupItem value="manual" className="flex-1 text-[13px]">I booked it myself</ToggleGroupItem>
      </ToggleGroup>
      {booking ? (
        <p className="text-xs text-[#71717a]" data-testid="lalamove-booking-note">
          CREOMS books Lalamove for the Customer&apos;s pin now, and the tracking link goes to the Customer by itself. The shop pays any difference from the fee quoted at checkout. The rider details fill in by themselves. Test keys: no real rider comes.
        </p>
      ) : <CourierFields form={form} />}
      {booking ? (
        <div className="space-y-1.5">
          <Label htmlFor={`rider-note-${id}`}>Note to the rider (optional)</Label>
          <Textarea
            id={`rider-note-${id}`}
            rows={2}
            maxLength={RIDER_NOTE_MAX}
            placeholder="Call on arrival, gate code 1234"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            aria-describedby={`rider-note-${id}-hint`}
          />
          <p id={`rider-note-${id}-hint`} className="flex justify-between text-xs text-[#71717a]">
            <span>Lalamove shows it to the rider under Note to drivers, after the Order number.</span>
            <span>{note.length}/{RIDER_NOTE_MAX}</span>
          </p>
        </div>
      ) : null}
    </OrderActionDialog>
  );
}

/**
 * The Fulfilment Module's one next move for an Order, from a board card or the Order detail. An Order is
 * dispatched with its courier booking and then delivered.
 * Every move shows at once and rolls back with the reason if the server refuses.
 */
export function FulfilmentMove({
  order,
  triggerClassName,
  triggerLabel,
  triggerVariant,
  onMove,
  steps = true,
  ...control
}: DialogControl & Trigger & {
  /**
   * `failedOpen`: an open failed delivery, which is resolved on the Order first, so it cannot be marked delivered.
   * `lalamoveLive`: Lalamove's own booking is out. Lalamove marks it delivered with its proof when the rider completes
   * it, and Staff may also mark it by hand (owner's decision, 2026-12-08): Lalamove's stage (`lalamove.status`) shows
   * above Mark as delivered, whose link starts as the booking's share link (`trackingUrl`).
   */
  order: { id: number; status: string; paymentMethod: string; total: number; failedOpen?: boolean; lalamoveLive?: boolean; lalamove?: { status: string } | null; trackingUrl?: string | null };
  /** Shows the Order in its next status at once; every move calls it, and a refusal rolls it back. */
  onMove?: (status: MoveStatus) => void;
  /** Shows Lalamove's stage above Mark as delivered while its booking is out; off where the caller shows it itself. */
  steps?: boolean;
}) {
  const { id } = order;

  if (readyToPrepare(order)) {
    return (
      <OrderActionDialog
        {...control}
        trigger={triggerLabel ?? "Pack order"}
        triggerVariant={triggerVariant}
        triggerClassName={cn(triggerLabel === undefined && PACK_COLOUR, triggerClassName)}
        title={`Pack Order #${id}?`}
        description="Your name is recorded as the packer and the stock is deducted. The Order stays in To ship, marked Packed; Staff with the Orders Module can still cancel it until it is dispatched."
        confirm="Pack order"
        busy="Packing…"
        run={() => startPreparing(id)}
        onOptimistic={onMove && (() => onMove("preparing"))}
        successMessage={`Order #${id} packed.`}
      />
    );
  }
  if (order.status === "preparing") {
    return <DispatchDelivery {...control} id={id} triggerClassName={triggerClassName} triggerLabel={triggerLabel} triggerVariant={triggerVariant} onMove={onMove} />;
  }
  if (order.status === "dispatched" && !order.failedOpen) {
    const deliver = (
      <MarkDelivered {...control} id={id} cod={order.paymentMethod === "cash-on-delivery"} total={order.total}
        savedLink={order.trackingUrl}
        triggerClassName={triggerClassName} triggerLabel={triggerLabel} triggerVariant={triggerVariant} onMove={onMove} />
    );
    if (!order.lalamoveLive || !steps) return deliver;
    return (
      <div className="flex flex-col gap-1.5">
        <LalamoveSteps status={order.lalamove?.status} />
        {deliver}
      </div>
    );
  }
  return null;
}
