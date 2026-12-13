"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ABOVE_ROW_LINK } from "@/components/shared/row-link";
import { cn } from "@/lib/utils";

import { OrderActionDialog, type ChangeResult } from "./action-dialog";
import { deliverOrder, startPreparing } from "./actions";
import { linkProblem } from "./dispatch-record";
import { readyToPrepare } from "./fulfilment";
import { MOVE_COLOUR, type MoveStatus } from "./fulfilment-moves";

/**
 * Bulk moves on the Orders and Delivery pages (owner's request, 2026-12-13): Staff tick Orders, or Select all, and move
 * them on together. Only the moves that need nothing typed per Order can be done in bulk:
 * - Pack: a To pack Order, as its own Pack order does.
 * - Mark as delivered: a dispatched Order that has a courier link from dispatch (its proof) and no open failed delivery.
 *   Cash on Delivery is left out: each one needs the cash collected counted.
 * Dispatch is never in bulk: each Order needs its own booking. Each Order goes through the same server action as its own
 * button (same checks, same audit under the person's name), one after another; the moves show at once and roll back if the
 * server refuses, as a single move does, and the toast names each Order it refused and why.
 *
 * Select mode (owner's request, 2026-12-13): the bar shows a Select button. While selecting, clicking a card or row ticks
 * it instead of opening the Order, Select all appears, and Esc or Done stops selecting and clears the ticks.
 */

export type BulkKind = "pack" | "deliver";

export type BulkOrder = {
  id: number;
  status: string;
  paymentMethod?: string;
  failedOpen?: boolean;
  trackingUrl?: string | null;
  saving?: boolean;
};

const MOVE: Record<BulkKind, MoveStatus> = { pack: "preparing", deliver: "delivered" };

/** The bulk move an Order can take, or null when it has none (it then shows no checkbox). */
export function bulkKindOf(order: BulkOrder): BulkKind | null {
  if (order.saving) return null;
  if (order.paymentMethod !== undefined && readyToPrepare({ status: order.status, paymentMethod: order.paymentMethod })) return "pack";
  if (
    order.status === "dispatched" && !order.failedOpen && order.paymentMethod !== undefined && order.paymentMethod !== "cash-on-delivery"
    && order.trackingUrl && !linkProblem(order.trackingUrl.trim())
  ) return "deliver";
  return null;
}

/** A Delivery or board Order as a bulk move sees it: its tracking link is the courier's. */
export const bulkOrder = <T extends BulkOrder & { courier: { trackingUrl: string | null } | null }>(order: T): T => ({ ...order, trackingUrl: order.courier?.trackingUrl ?? null });

/** The ticked Orders, kept to those still shown and still movable: a refresh that moves one on drops it. */
export function useBulkSelection<T extends BulkOrder>(orders: readonly T[]) {
  const [ids, setIds] = useState<ReadonlySet<number>>(() => new Set());
  const [active, setActive] = useState(false);
  const selectable = orders.filter((o) => bulkKindOf(o) !== null);
  const selected = selectable.filter((o) => ids.has(o.id));
  return {
    selectable,
    selected,
    /** Select mode is on: cards and rows tick instead of opening, and the checkboxes show. */
    active: active && selectable.length > 0,
    start: () => setActive(true),
    /** Stops selecting and clears every tick. */
    stop: () => { setActive(false); setIds(new Set()); },
    isSelected: (id: number) => ids.has(id),
    toggle: (id: number, on: boolean) => setIds((current) => {
      const next = new Set(current);
      if (on) next.add(id); else next.delete(id);
      return next;
    }),
    setAll: (on: boolean) => setIds(on ? new Set(selectable.map((o) => o.id)) : new Set()),
    clear: () => setIds(new Set()),
  };
}

export type BulkSelection = ReturnType<typeof useBulkSelection<BulkOrder>>;

/** One Order's checkbox, above the row's or card's link. Shown only in Select mode, for an Order with a bulk move. */
export function BulkCheckbox({ order, selection, className }: { order: BulkOrder; selection: BulkSelection; className?: string }) {
  if (!selection.active || bulkKindOf(order) === null) return null;
  return (
    <Checkbox
      aria-label={`Select Order #${order.id}`}
      checked={selection.isSelected(order.id)}
      onCheckedChange={(value) => selection.toggle(order.id, value === true)}
      onClick={(event) => event.stopPropagation()}
      className={cn(ABOVE_ROW_LINK, "bg-white", className)}
    />
  );
}

/**
 * In Select mode, covers the whole card or row (it must be `relative`) so a click ticks the Order instead of opening it.
 * An Order with no bulk move is dimmed and does nothing. Nothing outside Select mode.
 */
export function BulkSelectOverlay({ order, selection }: { order: BulkOrder; selection: BulkSelection }) {
  if (!selection.active) return null;
  if (bulkKindOf(order) === null) {
    return <div data-bulk-unselectable aria-hidden title="This Order cannot be moved with others" className="absolute inset-0 z-20 cursor-not-allowed rounded-[inherit] bg-white/60" />;
  }
  const on = selection.isSelected(order.id);
  return (
    <button
      type="button"
      data-bulk-overlay
      aria-pressed={on}
      aria-label={`${on ? "Unselect" : "Select"} Order #${order.id}`}
      onClick={(event) => { event.preventDefault(); event.stopPropagation(); selection.toggle(order.id, !on); }}
      className={cn(
        "absolute inset-0 z-20 cursor-pointer rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-[#5b2a86]",
        on ? "bg-[#5b2a86]/[0.06] ring-2 ring-inset ring-[#5b2a86]" : "hover:bg-[#5b2a86]/[0.03]",
      )}
    />
  );
}

/** A board card's Select-mode cover, from the board's selection; nothing when the board has none. */
export function CardBulkOverlay({ order }: { order: BulkOrder & { courier: { trackingUrl: string | null } | null } }) {
  const selection = useContext(BulkContext);
  return selection ? <BulkSelectOverlay order={bulkOrder(order)} selection={selection} /> : null;
}

/** A board's selection, read by its cards. */
export const BulkContext = createContext<BulkSelection | null>(null);

/** A board card's checkbox, from the board's selection; nothing when the board has none. */
export function CardBulkCheckbox({ order }: { order: BulkOrder & { courier: { trackingUrl: string | null } | null } }) {
  const selection = useContext(BulkContext);
  return selection ? <BulkCheckbox order={bulkOrder(order)} selection={selection} /> : null;
}

const ids = (orders: readonly BulkOrder[]) => orders.map((o) => `#${o.id}`).join(", ");

/** Runs each Order's own action in turn; the answer names every Order refused and why. */
export async function runEach(orders: readonly BulkOrder[], run: (id: number) => Promise<ChangeResult>, done: string): Promise<ChangeResult> {
  const refused: string[] = [];
  for (const order of orders) {
    let outcome: ChangeResult;
    try {
      outcome = await run(order.id);
    } catch {
      outcome = { ok: false, reason: "CREOMS could not save that. Try again in a moment." };
    }
    if (!outcome.ok) refused.push(`#${order.id}: ${outcome.reason}`);
  }
  if (refused.length === 0) return { ok: true };
  const moved = orders.length - refused.length;
  return { ok: false, reason: `${moved} of ${orders.length} ${done}. Not moved: ${refused.join(" ")}` };
}

const plural = (n: number) => `${n} Order${n === 1 ? "" : "s"}`;

/**
 * The bar above a list or board: Select all, how many are ticked, and one button per bulk move they can take. Shown only
 * to people who can move Orders, and only when an Order here has a bulk move.
 */
export function BulkMoveBar({ selection, onMove }: { selection: BulkSelection; onMove: (id: number, status: MoveStatus) => void }) {
  const { selectable, selected, active, stop } = selection;
  // Esc stops selecting, unless it is closing a dialog or menu first.
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu], [role=listbox]")) return;
      stop();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, stop]);
  if (selectable.length === 0) return null;
  const packing = selected.filter((o) => bulkKindOf(o) === "pack");
  const delivering = selected.filter((o) => bulkKindOf(o) === "deliver");
  const all = selected.length === selectable.length;
  const optimistic = (orders: readonly BulkOrder[], kind: BulkKind) => () => {
    for (const order of orders) onMove(order.id, MOVE[kind]);
    selection.stop();
  };

  if (!active) {
    return (
      <div data-bulk-bar className="flex shrink-0 flex-wrap items-center gap-3 rounded-xl border border-[#e6e1ee] bg-white px-4 py-2.5 text-sm">
        <Button type="button" variant="outline" size="sm" onClick={selection.start}>Select</Button>
        <span className="text-[#6e6680]">Pack or mark delivered several Orders at once.</span>
      </div>
    );
  }

  return (
    <div data-bulk-bar className="flex shrink-0 flex-wrap items-center gap-3 rounded-xl border border-[#e6e1ee] bg-white px-4 py-2.5 text-sm">
      <label className="flex cursor-pointer items-center gap-2 font-medium text-[#1f1a2e]">
        <Checkbox
          aria-label="Select all"
          checked={all ? true : selected.length > 0 ? "indeterminate" : false}
          onCheckedChange={() => selection.setAll(!all)}
        />
        Select all ({selectable.length})
      </label>
      <span className="text-[#6e6680]">{selected.length > 0 ? `${plural(selected.length)} selected` : "Click Orders to select them. Press Esc to stop."}</span>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {packing.length > 0 && (
          <OrderActionDialog
            trigger={`Pack ${plural(packing.length)}`}
            triggerClassName={cn(MOVE_COLOUR.preparing, "px-3 py-1.5 text-[13px]")}
            title={`Pack ${plural(packing.length)}?`}
            description={`Your name is recorded as the packer of each and its stock is deducted: ${ids(packing)}. They stay in To ship, marked Packed.`}
            confirm={`Pack ${plural(packing.length)}`}
            busy="Packing…"
            run={() => runEach(packing, startPreparing, "packed")}
            onOptimistic={optimistic(packing, "pack")}
            successMessage={`${plural(packing.length)} packed.`}
          />
        )}
        {delivering.length > 0 && (
          <OrderActionDialog
            trigger={`Mark ${plural(delivering.length)} delivered`}
            triggerClassName={cn(MOVE_COLOUR.delivered, "px-3 py-1.5 text-[13px]")}
            title={`Mark ${plural(delivering.length)} as delivered?`}
            description={`The store records the delivery time now and emails each Customer, with the courier link from dispatch as the proof: ${ids(delivering)}.`}
            confirm={`Mark ${plural(delivering.length)} delivered`}
            busy="Marking delivered…"
            run={() => runEach(delivering, (id) => deliverOrder(id), "marked delivered")}
            onOptimistic={optimistic(delivering, "deliver")}
            successMessage={`${plural(delivering.length)} marked delivered.`}
          />
        )}
        {selected.length > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={selection.clear}>Clear</Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={stop}>Done</Button>
      </div>
    </div>
  );
}
