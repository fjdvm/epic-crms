import { ChevronRight } from "lucide-react";

import { orderLabel } from "@/features/customer-profiles/rules";
import { PILL } from "@/features/tickets/pill";
import { cn } from "@/lib/utils";

import { readyToPrepare } from "./fulfilment";
import { boardStatusLabel } from "./fulfilment-layout";
import { FulfilmentMove, type MoveStatus } from "./fulfilment-moves";
import { STATUS_PILLS, StatusPill } from "./status-pill";

/** The phase an Order moves to from where it is now, or null when nothing on the Orders page moves it on. */
export function nextMove(order: { status: string; paymentMethod?: string; failedOpen?: boolean }): MoveStatus | null {
  if (order.paymentMethod !== undefined && readyToPrepare({ status: order.status, paymentMethod: order.paymentMethod })) return "preparing";
  if (order.status === "preparing") return "dispatched";
  // An open failed delivery is resolved on the Order (rebook it), never marked delivered from here.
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
};

const NEXT_WORDS: Record<MoveStatus, string> = {
  preparing: "Pack, moving it to Preparing",
  dispatched: "Dispatch, moving it to Out for delivery",
  delivered: "Mark as delivered",
};

/**
 * The Order's status as a button: its text is where the Order is now, and a click opens the confirm dialog for the next
 * phase (pack, dispatch, deliver). Shown only to people holding the Fulfilment Module, which those moves need; everyone
 * else, and every Order with no next phase, gets the plain status pill.
 * `size` "pill" sits in the table's Status column; "card" fills a board card's width, worded as on the board.
 */
export function StatusMoveButton({
  order,
  canMove,
  size,
  onMove,
}: {
  order: { id: number; status: string; paymentMethod?: string; total: number; failedOpen?: boolean };
  canMove: boolean;
  size: "pill" | "card";
  onMove?: (status: MoveStatus) => void;
}) {
  const next = nextMove(order);
  const label = size === "card" ? boardStatusLabel(order.status) : orderLabel(order.status);

  if (!canMove || next === null || order.paymentMethod === undefined) {
    if (size === "pill") return <StatusPill status={order.status} />;
    return (
      <span className={cn("block w-full rounded-lg px-2 py-1.5 text-center text-[13px] font-medium leading-[normal]", STATUS_PILLS[order.status] ?? PILL.grey)}>
        {label}
      </span>
    );
  }

  const pill = STATUS_PILLS[order.status] ?? PILL.grey;
  // The ghost button's hover would grey it out; it keeps the pill's own colours and only darkens a little.
  const colours = cn(pill, HOVER[pill]);

  return (
    <span title={`${NEXT_WORDS[next]} (Order #${order.id})`} className={size === "card" ? "block w-full" : "inline-flex"}>
      <FulfilmentMove
        order={{ ...order, paymentMethod: order.paymentMethod }}
        onMove={onMove}
        triggerLabel={
          <>
            {label}
            <ChevronRight aria-hidden className="size-3.5" />
          </>
        }
        triggerVariant="ghost"
        triggerClassName={cn(
          colours,
          "gap-1 hover:brightness-95",
          size === "card"
            ? "w-full px-2 py-1.5 text-[13px] font-semibold"
            : "rounded-full px-[10px] py-[3px] text-xs font-medium [&_svg]:size-3",
        )}
      />
    </span>
  );
}
