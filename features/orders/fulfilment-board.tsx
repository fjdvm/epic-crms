"use client";

import { useEffect, useOptimistic, useRef, useState, type HTMLAttributes, type Ref } from "react";
import Link from "next/link";
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd";

import { EmptyState } from "@/components/shared/empty-state";
import { StatusTabs } from "@/components/shared/status-tabs";
import { TablePagination, useClientPagination } from "@/components/shared/table-pagination";
import { ABOVE_ROW_LINK, CLICKABLE_ROW, RowLink } from "@/components/shared/row-link";
import { formatDate } from "@/features/customer-profiles/format";
import { orderLabel } from "@/features/customer-profiles/rules";

import { useDeliveryFilter } from "./delivery-filters";
import { DELIVERY_TABS, ordersInColumn, ordersOnTab, type FulfilmentBoard, type FulfilmentOrder, type FulfilmentTab } from "./fulfilment";
import { boardNote, COLUMN_FRAME, COLUMNS_FRAME_3, DELIVERY_BOARD_COLUMNS } from "./fulfilment-layout";
import { CustomerAndTotal } from "./order-total";
import { PhaseChips } from "./phase-chips";
import { FulfilmentMove, type MoveStatus } from "./fulfilment-moves";
import { MoveRules } from "./move-rules";
import { UnreachableBadge } from "./unreachable-badge";
import { BulkContext, BulkMoveBar, bulkOrder, CardBulkCheckbox, CardBulkOverlay, useBulkSelection } from "./bulk-moves";

/** The columns a card may be dragged to from each column. A drop only opens the card's own next move (pack, dispatch or deliver) to confirm. */
const DROPS: Record<string, string> = {
  "to-ship": "to-receive",
  "to-receive": "completed",
};

export function allowsDrop(from: string, to: string): boolean {
  return DROPS[from] === to;
}

/** What every card needs to make its move; `asking` is the Order whose confirm dialog is open. */
type Moves = {
  asking: number | null;
  ask: (id: number | null) => void;
  onMove: (id: number, status: MoveStatus) => void;
};

function FulfilmentCard({ order, moves, ref, ...drag }: { order: FulfilmentOrder; moves: Moves; ref?: Ref<HTMLLIElement> } & HTMLAttributes<HTMLLIElement>) {
  return (
    <li
      {...drag}
      ref={ref}
      data-fulfilment-card
      className={`${CLICKABLE_ROW} flex flex-col gap-1.5 rounded-xl border border-[#e6e1ee] bg-white p-3.5 leading-[normal]`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <CardBulkOverlay order={order} />
        <CardBulkCheckbox order={order} />
        <RowLink href={`/delivery/${order.id}`} draggable={false} className="flex-1 text-sm font-semibold text-[#5b2a86]">
          #{order.id}
        </RowLink>
        <PhaseChips order={order} />
      </div>
      <CustomerAndTotal order={order} />
      <p className="truncate text-xs text-[#6e6680]">
        {order.lines.map((l) => `${l.product} ×${l.quantity}`).join(", ")}
      </p>
      <p className="truncate text-xs text-[#6e6680]">
        {["delivered", "received"].includes(order.status) && order.deliveredAt
          ? `Delivered ${formatDate(order.deliveredAt)}`
          : `${orderLabel(order.fulfillmentMethod)} · ${orderLabel(order.paymentMethod)}`}
      </p>
      <UnreachableBadge order={order} />
      {order.failedOpen && (
        <Link href={`/orders/${order.id}/failed-delivery`} className={`${ABOVE_ROW_LINK} text-xs font-medium text-[#b42318]`}>
          Failed delivery · resolve
        </Link>
      )}
      {order.packedBy && <p className="truncate text-xs text-[#6e6680]">Packed by {order.packedBy.name}</p>}
      <div className={`${ABOVE_ROW_LINK} mt-1 empty:hidden`}>
        <FulfilmentMove
          order={{ ...order, trackingUrl: order.courier?.trackingUrl }}
          triggerClassName="w-full px-2 py-1.5 text-[13px]"
          open={moves.asking === order.id}
          onOpenChange={(open) => moves.ask(open ? order.id : null)}
          onMove={(status) => moves.onMove(order.id, status)}
          triggerBusy={order.saving}
        />
      </div>
    </li>
  );
}

const EMPTY = <EmptyState bare compact title="No Orders here." description="Nothing at this step right now." />;

/** One phase of the All active board: scrolls and pages on its own. */
function Column({ id, label, orders, dragFrom, moves }: { id: string; label: string; orders: FulfilmentOrder[]; dragFrom: string | null; moves: Moves }) {
  const pages = useClientPagination(orders);
  const section = useRef<HTMLElement>(null);
  // A new page starts at the top. The list is not remounted: the drag library holds on to its element.
  useEffect(() => {
    const list = section.current?.querySelector("ul");
    if (list) list.scrollTop = 0;
  }, [pages.page]);

  return (
    <section ref={section} aria-label={label} className={COLUMN_FRAME}>
      <h2 className="flex items-center gap-1.5 px-1 pb-2 text-[13px] font-semibold text-[#1f1a2e]">
        {label}
        <span className="rounded-full bg-white px-1.5 py-px text-[11px] text-[#52525b]">{orders.length}</span>
      </h2>
      {boardNote(id) && <p className="px-1 pb-2 text-xs text-[#6e6680]">{boardNote(id)}</p>}
      <Droppable droppableId={id} isDropDisabled={dragFrom !== null && dragFrom !== id && !allowsDrop(dragFrom, id)}>
        {(drop, { isDraggingOver }) => (
          <ul
            {...drop.droppableProps}
            ref={drop.innerRef}
            className={`min-h-0 flex-1 overflow-y-auto rounded-lg ${isDraggingOver && dragFrom !== id ? "ring-2 ring-inset ring-[#5b2a86]" : ""}`}
          >
            {pages.pageItems.map((order, index) => (
              <Draggable key={order.id} draggableId={String(order.id)} index={index} isDragDisabled={id === "completed"}>
                {(card) => (
                  <FulfilmentCard {...card.draggableProps} {...card.dragHandleProps} ref={card.innerRef} style={{ ...card.draggableProps.style, marginBottom: 10 }} order={order} moves={moves} />
                )}
              </Draggable>
            ))}
            {drop.placeholder}
            {orders.length === 0 && <li>{EMPTY}</li>}
          </ul>
        )}
      </Droppable>
      {pages.totalPages > 1 && <TablePagination pagination={pages} compact />}
    </section>
  );
}

/** All active: a column for each phase. A drop only asks; the move's own dialog still has to be confirmed. */
function Columns({ board, moves, sorted }: { board: FulfilmentBoard; moves: Moves; sorted: (orders: FulfilmentOrder[]) => FulfilmentOrder[] }) {
  const [dragFrom, setDragFrom] = useState<string | null>(null);

  function dropped({ draggableId, source, destination }: DropResult) {
    setDragFrom(null);
    if (destination && allowsDrop(source.droppableId, destination.droppableId)) moves.ask(Number(draggableId));
  }

  return (
    <DragDropContext onDragStart={({ source }) => setDragFrom(source.droppableId)} onDragEnd={dropped}>
      <div className={COLUMNS_FRAME_3}>
        {DELIVERY_BOARD_COLUMNS.map(({ key, label }) => (
          <Column key={key} id={key} label={label} orders={sorted(ordersInColumn(board, key))} dragFrom={dragFrom} moves={moves} />
        ))}
      </div>
    </DragDropContext>
  );
}

/** Every other tab: one paged grid that scrolls inside the page. */
function Grid({ tab, orders, moves }: { tab: FulfilmentTab; orders: FulfilmentOrder[]; moves: Moves }) {
  const pages = useClientPagination(orders);

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-[#efebf4] px-3 py-3.5 leading-[normal]">
      {boardNote(tab) ? <p className="px-1 pb-2.5 text-xs text-[#6e6680]">{boardNote(tab)}</p> : null}
      {orders.length === 0 ? (
        EMPTY
      ) : (
        <>
          <div key={pages.page} className="min-h-0 flex-1 overflow-y-auto">
            <ul className="grid grid-cols-4 gap-2.5">
              {pages.pageItems.map((order) => (
                <FulfilmentCard key={order.id} order={order} moves={moves} />
              ))}
            </ul>
          </div>
          <TablePagination pagination={pages} itemLabel="Orders" />
        </>
      )}
    </div>
  );
}

/** The board with one Order moved to a status, as it will be once the server confirms. */
function moved(board: FulfilmentBoard, { id, status }: { id: number; status: MoveStatus }): FulfilmentBoard {
  return { orders: board.orders.map((o) => (o.id === id ? { ...o, status, saving: true, ...(status === "delivered" ? { deliveredAt: new Date(), completedAt: new Date() } : {}) } : o)) };
}

/** Tabs filter the same Orders; none of them is a status. */
export function FulfilmentBoardView({ board: served }: { board: FulfilmentBoard }) {
  const [all, move] = useOptimistic(served, moved);
  const { filtered: board, sorted, menus } = useDeliveryFilter(all);
  const [tab, setTab] = useState<FulfilmentTab>("all-active");
  const [asking, setAsking] = useState<number | null>(null);
  const moves: Moves = { asking, ask: setAsking, onMove: (id, status) => move({ id, status }) };
  // Bulk moves (2026-12-13): Select all takes every movable delivery on this tab.
  const selection = useBulkSelection(ordersOnTab(board, tab).map(bulkOrder));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      {menus}
      <StatusTabs
        label="Delivery"
        active={tab}
        onSelect={setTab}
        tabs={DELIVERY_TABS.map(({ key, label }) => ({ key, label, count: ordersOnTab(board, key).length }))}
      />

      <BulkMoveBar selection={selection} onMove={moves.onMove} />
      <BulkContext.Provider value={selection}>
        <div role="tabpanel" aria-label={DELIVERY_TABS.find((t) => t.key === tab)?.label} className="flex min-h-0 flex-1 flex-col">
          {tab === "all-active" ? <Columns board={board} moves={moves} sorted={sorted} /> : <Grid key={tab} tab={tab} orders={sorted(ordersOnTab(board, tab))} moves={moves} />}
        </div>
      </BulkContext.Provider>

      <MoveRules />
    </div>
  );
}
