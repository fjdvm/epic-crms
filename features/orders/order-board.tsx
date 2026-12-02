"use client";

import { useEffect, useOptimistic, useRef, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@/components/shared/empty-state";
import { StatusTabs } from "@/components/shared/status-tabs";
import { FieldFilterMenu } from "@/components/shared/table-controls/filter-menu";
import { TablePagination, useClientPagination } from "@/components/shared/table-pagination";
import { ABOVE_ROW_LINK, CLICKABLE_ROW, RowLink } from "@/components/shared/row-link";
import { formatDate } from "@/features/customer-profiles/format";
import { orderLabel } from "@/features/customer-profiles/rules";

import { DELIVERY_FILTERS, useDeliveryFilter } from "./delivery-filters";
import { ordersOnTab, TABS, type FulfilmentBoard, type FulfilmentOrder, type FulfilmentTab } from "./fulfilment";
import { BOARD_COLUMNS, boardStatusLabel, COLUMN_FRAME, COLUMNS_FRAME } from "./fulfilment-layout";
import type { MoveStatus } from "./fulfilment-moves";
import { MoveRules } from "./move-rules";
import { ViewToggle, type OrderListParams } from "./order-view-toggle";
import { StatusMoveButton } from "./status-move";

/**
 * The Orders page's card view. It is the Orders page's own board, kept apart from the Delivery page's so each can
 * change on its own; it never sends anyone to Delivery. Each card's button shows where the Order is now and moves it to
 * its next phase once confirmed.
 */

type Move = (id: number, status: MoveStatus) => void;

function OrderCard({ order, canMove, onMove }: { order: FulfilmentOrder; canMove: boolean; onMove: Move }) {
  return (
    <li
      data-order-card
      className={`${CLICKABLE_ROW} flex flex-col gap-1.5 rounded-xl border border-[#e6e1ee] bg-white p-3.5 leading-[normal]`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <RowLink href={`/orders/${order.id}`} className="flex-1 text-sm font-semibold text-[#5b2a86]">
          #{order.id}
        </RowLink>
        <span className="rounded-full bg-[#efe6f8] px-2.5 py-[3px] text-xs font-medium text-[#5b2a86]">
          {boardStatusLabel(order.status)}
        </span>
      </div>
      <p className="truncate text-[13px] font-medium text-[#1f1a2e]">{order.customerName}</p>
      <p className="truncate text-xs text-[#6e6680]">
        {order.lines.map((l) => `${l.product} ×${l.quantity}`).join(", ")}
      </p>
      <p className="truncate text-xs text-[#6e6680]">
        {["delivered", "received"].includes(order.status) && order.deliveredAt
          ? `Delivered ${formatDate(order.deliveredAt)}`
          : `${orderLabel(order.fulfillmentMethod)} · ${orderLabel(order.paymentMethod)}`}
      </p>
      {order.failedOpen && (
        <Link href={`/orders/${order.id}/failed-delivery`} className={`${ABOVE_ROW_LINK} text-xs font-medium text-[#b42318]`}>
          Failed delivery · resolve
        </Link>
      )}
      {order.packedBy && <p className="truncate text-xs text-[#6e6680]">Packed by {order.packedBy.name}</p>}
      {!["delivered", "received"].includes(order.status) && (
        <div className={`${ABOVE_ROW_LINK} mt-1`}>
          <StatusMoveButton order={order} canMove={canMove} size="card" onMove={(status) => onMove(order.id, status)} />
        </div>
      )}
    </li>
  );
}

const EMPTY = <EmptyState bare compact title="No Orders here." description="Nothing at this step right now." />;
const COMPLETED_NOTE = "Completed shows the last 7 days.";

/** One phase of the All active board: scrolls and pages on its own. */
function Column({ id, label, orders, canMove, onMove }: { id: string; label: string; orders: FulfilmentOrder[]; canMove: boolean; onMove: Move }) {
  const pages = useClientPagination(orders);
  const list = useRef<HTMLUListElement>(null);
  // A new page starts at the top.
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [pages.page]);

  return (
    <section aria-label={label} className={COLUMN_FRAME}>
      <h2 className="flex items-center gap-1.5 px-1 pb-2 text-[13px] font-semibold text-[#1f1a2e]">
        {label}
        <span className="rounded-full bg-white px-1.5 py-px text-[11px] text-[#52525b]">{orders.length}</span>
      </h2>
      {id === "completed" && <p className="px-1 pb-2 text-xs text-[#6e6680]">{COMPLETED_NOTE}</p>}
      <ul ref={list} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto rounded-lg">
        {pages.pageItems.map((order) => (
          <OrderCard key={order.id} order={order} canMove={canMove} onMove={onMove} />
        ))}
        {orders.length === 0 && <li>{EMPTY}</li>}
      </ul>
      {pages.totalPages > 1 && <TablePagination pagination={pages} compact />}
    </section>
  );
}

/** Every other tab: one paged grid that scrolls inside the page. */
function Grid({ tab, orders, canMove, onMove }: { tab: FulfilmentTab; orders: FulfilmentOrder[]; canMove: boolean; onMove: Move }) {
  const pages = useClientPagination(orders);

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-[#efebf4] px-3 py-3.5 leading-[normal]">
      {tab === "completed" || tab === "all" ? <p className="px-1 pb-2.5 text-xs text-[#6e6680]">{COMPLETED_NOTE}</p> : null}
      {orders.length === 0 ? (
        EMPTY
      ) : (
        <>
          <div key={pages.page} className="min-h-0 flex-1 overflow-y-auto">
            <ul className="grid grid-cols-4 gap-2.5">
              {pages.pageItems.map((order) => (
                <OrderCard key={order.id} order={order} canMove={canMove} onMove={onMove} />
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
  return { orders: board.orders.map((o) => (o.id === id ? { ...o, status, ...(status === "delivered" ? { deliveredAt: new Date() } : {}) } : o)) };
}

/** `canMove` is true for people holding the Fulfilment Module, which the moves need; others see the board read-only. */
export function OrderBoardView({ board: served, params, canMove }: { board: FulfilmentBoard; params: OrderListParams; canMove: boolean }) {
  const [all, move] = useOptimistic(served, moved);
  const { filter, filtered: board } = useDeliveryFilter(all);
  const [tab, setTab] = useState<FulfilmentTab>("all-active");
  const onMove: Move = (id, status) => move({ id, status });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <div className="flex shrink-0 items-center gap-2">
        <StatusTabs
          label="Order board tabs"
          className="min-w-0 flex-1"
          active={tab}
          onSelect={setTab}
          tabs={TABS.map(({ key, label }) => ({ key, label, count: ordersOnTab(board, key).length }))}
          actions={<FieldFilterMenu fields={DELIVERY_FILTERS} rows={all.orders} state={filter} />}
        />
        <ViewToggle params={params} />
      </div>

      <div role="tabpanel" aria-label={TABS.find((t) => t.key === tab)?.label} className="flex min-h-0 flex-1 flex-col">
        {tab === "all-active" ? (
          <div className={COLUMNS_FRAME}>
            {BOARD_COLUMNS.map(({ key, label }) => (
              <Column key={key} id={key} label={label} orders={ordersOnTab(board, key)} canMove={canMove} onMove={onMove} />
            ))}
          </div>
        ) : (
          <Grid key={tab} tab={tab} orders={ordersOnTab(board, tab)} canMove={canMove} onMove={onMove} />
        )}
      </div>

      <MoveRules />
    </div>
  );
}
