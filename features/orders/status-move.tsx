import { ChevronRight, Loader2 } from "lucide-react";

import { PILL } from "@/features/tickets/pill";
import { cn } from "@/lib/utils";

import { readyToPrepare } from "./fulfilment";
import { FulfilmentMove, MOVE_COLOUR, type MoveStatus } from "./fulfilment-moves";
import { LalamoveSteps } from "./lalamove-steps";
import { PHASE_PILLS, phaseOf, phaseWord } from "./order-phase";
import { StatusPill } from "./status-pill";

/** The phase an Order moves to from where it is now, or null when nothing on the Orders page moves it on. */
export function nextMove(order: { status: string; paymentMethod?: string; failedOpen?: boolean; lalamoveLive?: boolean }): MoveStatus | null {
  if (order.paymentMethod !== undefined && readyToPrepare({ status: order.status, paymentMethod: order.paymentMethod })) return "preparing";
  if (order.status === "preparing") return "dispatched";
  // An open failed delivery is resolved on the Order (rebook it), never marked delivered from here. A delivery Lalamove's
  // own booking still carries can be marked delivered by hand too (owner's decision, 2026-12-08).
  if (order.status === "dispatched") return order.failedOpen ? null : "delivered";
  return null;
}

/** The ghost button's hover, written out so Tailwind sees each class: the pill's own colours, kept on hover. */
const HOVER: Record<string, string> = {
  [PILL.red]: "hover:bg-[#fbe6e0] hover:text-[#9a3412]",
  [PILL.grey]: "hover:bg-[#eeecf2] hover:text-[#5a5368]",
  [PILL.amber]: "hover:bg-[#fdf1d8] hover:text-[#8a5a00]",
  [PILL.green]: "hover:bg-[#e3f4e8] hover:text-[#1e6b3a]",
  [PILL.blue]: "hover:bg-[#e3eefb] hover:text-[#1d4f91]",
  [PILL.purple]: "hover:bg-[#efe6f8] hover:text-[#5b2a86]",
  [PILL.teal]: "hover:bg-[#ddf3ef] hover:text-[#0f5f56]",
};

const NEXT_WORDS: Record<MoveStatus, string> = {
  preparing: "Pack, marking it Packed",
  dispatched: "Dispatch, moving it to To receive",
  delivered: "Mark as delivered, moving it to Delivered",
};

/**
 * The Order's phase as a button: its text is where the Order is now (To ship shows its step, To pack or Packed), and a
 * click opens the confirm dialog for the next move (pack, dispatch, deliver). Shown only to people holding the
 * Fulfilment Module, which those moves need; everyone else, and every Order with no next move, gets the plain pill.
 * `size` "pill" sits in the table's Status column; "card" fills a board card's width.
 */
export function StatusMoveButton({
  order,
  canMove,
  size,
  onMove,
}: {
  order: { id: number; status: string; paymentMethod?: string; total: number; failedOpen?: boolean; lalamoveLive?: boolean; lalamove?: { status: string } | null; trackingUrl?: string | null; saving?: boolean };
  canMove: boolean;
  size: "pill" | "card";
  onMove?: (status: MoveStatus) => void;
}) {
  const next = nextMove(order);
  const label = phaseWord(order);
  const pill = PHASE_PILLS[phaseOf(order)] ?? PILL.grey;
  // A move just confirmed is shown at once; until the server answers, a spinner sits inside the button, which is disabled.
  const saving = order.saving === true;
  const spinner = <Loader2 aria-hidden data-testid="status-saving" className="size-3.5 animate-spin" />;

  if (!canMove || next === null || order.paymentMethod === undefined) {
    if (size === "pill") {
      return saving
        ? <span aria-busy className="inline-flex items-center gap-1"><StatusPill order={order} />{spinner}</span>
        : <StatusPill order={order} />;
    }
    return (
      <>
        <span aria-busy={saving || undefined} className={cn("flex w-full items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-center text-[13px] font-medium leading-[normal]", pill)}>
          {label}
          {saving && spinner}
        </span>
        {order.status === "dispatched" && !order.failedOpen && order.lalamoveLive && (
          <LalamoveSteps status={order.lalamove?.status} className="mt-1.5" />
        )}
      </>
    );
  }

  // A board card's button is solid in the next move's colour, as on the Delivery board; a table row keeps the pill's own
  // colours (the ghost button's hover would grey it out, so it only darkens a little).
  const card = size === "card";
  const colours = card ? cn(MOVE_COLOUR[next], "text-white") : cn(pill, HOVER[pill], "hover:brightness-95");

  const button = (
    <span title={saving ? `Saving Order #${order.id}…` : `${NEXT_WORDS[next]} (Order #${order.id})`} className={size === "card" ? "block w-full" : "inline-flex"}>
      <FulfilmentMove
        order={{ ...order, paymentMethod: order.paymentMethod }}
        onMove={onMove}
        steps={false}
        triggerBusy={saving}
        triggerLabel={
          <>
            {label}
            {saving ? spinner : <ChevronRight aria-hidden className="size-3.5" />}
          </>
        }
        triggerVariant={card ? "default" : "ghost"}
        triggerClassName={cn(
          colours,
          "gap-1",
          card
            ? "w-full px-2 py-1.5 text-[13px] font-semibold"
            : "rounded-full px-[10px] py-[3px] text-xs font-medium [&_svg]:size-3",
        )}
      />
    </span>
  );
  // A card keeps Lalamove's stage under the button while its booking is out (owner's decision, 2026-12-08); a table row
  // shows it in its own line.
  if (size !== "card" || next !== "delivered" || !order.lalamoveLive) return button;
  return (
    <>
      {button}
      <LalamoveSteps status={order.lalamove?.status} className="mt-1.5" />
    </>
  );
}
