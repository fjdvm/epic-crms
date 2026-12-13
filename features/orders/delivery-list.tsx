"use client";

import { TABLE_HEAD_ROW, TABLE_ROW, TABLE_CLICKABLE_ROW } from "@/components/ui/table";
import Link from "next/link";
import { Banknote, MapPin } from "lucide-react";
import { useOptimistic, useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { ABOVE_ROW_LINK } from "@/components/shared/row-link";
import { StatusTabs } from "@/components/shared/status-tabs";
import { NoMatches } from "@/components/shared/table-controls/use-table-state";
import { TablePagination, useClientPagination } from "@/components/shared/table-pagination";
import { formatAgo } from "@/features/customer-profiles/format";
import { cn } from "@/lib/utils";

import { DELIVERY_TABS, lalamoveStatusLabel, ordersOnTab, type FulfilmentBoard, type FulfilmentOrder, type FulfilmentTab } from "./fulfilment";
import { updatedAt, useDeliveryFilter } from "./delivery-filters";
import { bookingLabel, DELIVERY_COLUMNS, deliveryHref } from "./delivery-layout";
import type { MoveStatus } from "./fulfilment-moves";
import { StatusMoveButton } from "./status-move";
import { BulkCheckbox, BulkMoveBar, bulkOrder, BulkSelectOverlay, useBulkSelection, type BulkSelection } from "./bulk-moves";

const ROW = "flex w-full items-center justify-between gap-2";
const CELL = "flex items-start overflow-clip text-sm leading-[normal] text-[#1f1a2e]";

function moved(board: FulfilmentBoard, { id, status }: { id: number; status: MoveStatus }): FulfilmentBoard {
  return { orders: board.orders.map((o) => (o.id === id ? { ...o, status, saving: true, ...(status === "delivered" ? { deliveredAt: new Date(), completedAt: new Date() } : {}) } : o)) };
}

function Row({ order, onMove, selection }: { order: FulfilmentOrder; onMove: (status: MoveStatus) => void; selection: BulkSelection }) {
  const items = order.lines.map((l) => `${l.product} ×${l.quantity}`).join(", ");
  return (
    <li data-delivery-row className={cn(ROW, TABLE_CLICKABLE_ROW, TABLE_ROW)}>
      <div className={cn(CELL, DELIVERY_COLUMNS[0].className, "items-center gap-1.5 font-medium text-[#5b2a86]")}>
        <BulkSelectOverlay order={bulkOrder(order)} selection={selection} />
        {selection.active && <span className="flex w-4 shrink-0"><BulkCheckbox order={bulkOrder(order)} selection={selection} /></span>}
        <Link href={deliveryHref(order.id)} prefetch className="after:absolute after:inset-0" aria-label={`Delivery of Order #${order.id}`}>
          #{order.id}
        </Link>
      </div>
      <div className={cn(CELL, DELIVERY_COLUMNS[1].className)}><span className="truncate">{order.customerName}</span></div>
      <div className={cn(CELL, DELIVERY_COLUMNS[2].className)}><span className="truncate text-[#52525b]">{items}</span></div>
      <div className={cn(CELL, DELIVERY_COLUMNS[3].className, "flex-col gap-0.5")}>
        <span className="truncate">{order.courier?.name ?? (order.fulfillmentMethod === "pickup" ? "Pickup" : "—")}</span>
        <span className="truncate text-xs text-[#6e6680]">{bookingLabel(order)}</span>
      </div>
      <div className={cn(CELL, DELIVERY_COLUMNS[4].className)}>
        <span className="truncate">{order.courier?.rider ?? "—"}</span>
      </div>
      <div className={cn(CELL, DELIVERY_COLUMNS[5].className, "flex-col gap-1")}>
        <span className={ABOVE_ROW_LINK}>
          <StatusMoveButton
            order={{ id: order.id, status: order.status, paymentMethod: order.paymentMethod, total: order.total, failedOpen: order.failedOpen, lalamoveLive: order.lalamoveLive, trackingUrl: order.courier?.trackingUrl, saving: order.saving }}
            canMove
            size="pill"
            onMove={onMove}
          />
        </span>
        {order.lalamove && (
          <span className="flex items-center gap-1 text-xs text-[#6e6680]">
            <MapPin aria-hidden className="size-3" />
            {lalamoveStatusLabel(order.lalamove.status)}
          </span>
        )}
        {order.failedOpen && <span className="text-xs font-medium text-[#9a3412]">Failed delivery open</span>}
        {order.cashToRecord && (
          <span className="flex items-center gap-1 rounded-full bg-[#fdf1d8] px-2 py-0.5 text-[11px] font-medium text-[#8a5a00]">
            <Banknote aria-hidden className="size-3" />
            Cash to record
          </span>
        )}
      </div>
      <div className={cn(CELL, DELIVERY_COLUMNS[6].className, "text-xs text-[#6e6680]")}>{formatAgo(updatedAt(order))}</div>
    </li>
  );
}

/**
 * Every delivery with where it is now. The tabs are the board's; a row opens the delivery's details (the map, the rider,
 * Lalamove's own status). A move from the Status button shows at once and rolls back if the store refuses it.
 */
export function DeliveryListView({ board: served }: { board: FulfilmentBoard }) {
  const [all, move] = useOptimistic(served, moved);
  const { filtered: board, sorted, menus, narrowed, clear } = useDeliveryFilter(all);
  const [tab, setTab] = useState<FulfilmentTab>("all-active");
  const orders = sorted(ordersOnTab(board, tab));
  const pages = useClientPagination(orders, 25);
  // Bulk moves (2026-12-13): Select all takes every movable delivery on this tab, on every page.
  const selection = useBulkSelection(orders.map(bulkOrder));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      {menus}
      <StatusTabs
        label="Delivery"
        active={tab}
        onSelect={setTab}
        tabs={DELIVERY_TABS.map(({ key, label }) => ({ key, label, count: ordersOnTab(board, key).length }))}
      />
      <BulkMoveBar selection={selection} onMove={(id, status) => move({ id, status })} />
      <div role="tabpanel" aria-label={DELIVERY_TABS.find((t) => t.key === tab)?.label}
        className="flex min-h-0 flex-1 flex-col rounded-xl border border-[#e6e1ee] bg-white px-4 py-2">
        {orders.length === 0 && narrowed ? (
          <NoMatches noun="deliveries" onClear={clear} />
        ) : orders.length === 0 ? (
          <EmptyState title="No deliveries here." description="Nothing on this tab right now." />
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-auto">
              <div className="min-w-[960px]">
                <div role="row" className={cn(ROW, TABLE_HEAD_ROW)}>
                  {DELIVERY_COLUMNS.map((col) => <div key={col.key} role="columnheader" className={cn("flex", col.className)}>{col.header}</div>)}
                </div>
                <ul aria-label="Deliveries">
                  {pages.pageItems.map((order) => (
                    <Row key={order.id} order={order} selection={selection} onMove={(status) => move({ id: order.id, status })} />
                  ))}
                </ul>
              </div>
            </div>
            <TablePagination pagination={pages} itemLabel="deliveries" />
          </>
        )}
      </div>
    </div>
  );
}
