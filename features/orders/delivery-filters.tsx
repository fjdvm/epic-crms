"use client";

import { useMemo } from "react";

import { FieldFilterMenu, useFilterChoices } from "@/components/shared/table-controls/filter-menu";
import { ListToolbar } from "@/components/shared/table-controls/table-toolbar";
import { PRIORITY, PRIORITY_SORT, SortMenu, useSortState } from "@/components/shared/table-controls/sort-menu";
import { orderLabel } from "@/features/customer-profiles/rules";
import { filterByFields, rankThenOldest, sortRows, type ColumnDef, type FilterField } from "@/lib/table/sort-filter";

import { boardPhaseOf, lalamoveStatusLabel, type FulfilmentBoard, type FulfilmentOrder } from "./fulfilment";
import type { OrderPhase } from "./order-phase";
import { COD_ENABLED } from "./payment-methods";

/** Who carries the Order, as the Courier column shows it. */
export function courierOf(order: FulfilmentOrder): string {
  return order.courier?.name ?? (order.fulfillmentMethod === "pickup" ? "Pickup" : "Not booked");
}

/** The Filter menu's fields on Delivery and the Orders board, read off what each card or row already shows. */
export const DELIVERY_FILTERS: readonly FilterField<FulfilmentOrder>[] = [
  { key: "courier", label: "Courier", value: courierOf },
  { key: "payment", label: "Payment", value: (o) => orderLabel(o.paymentMethod) },
  { key: "method", label: "Fulfilment", value: (o) => orderLabel(o.fulfillmentMethod) },
  { key: "lalamove", label: "Lalamove status", value: (o) => (o.lalamove ? lalamoveStatusLabel(o.lalamove.status) : null) },
  { key: "flags", label: "Needs attention", options: [
    { value: "failed", label: "Failed delivery open" },
    // Cash on Delivery is hidden while COD_ENABLED is off (on since 2026-12-08).
    ...(COD_ENABLED ? [{ value: "cash", label: "Cash to record" }] : []),
  ], value: (o) => (o.failedOpen ? "failed" : o.cashToRecord ? "cash" : null) },
  { key: "customer", label: "Customer", value: (o) => o.customerName },
];

/** When the row last changed, as far as the Delivery page knows. */
export function updatedAt(order: FulfilmentOrder): Date {
  const times = [order.createdAt, order.deliveredAt, order.lalamove?.updatedAt].filter((t): t is Date => t instanceof Date);
  return new Date(Math.max(...times.map((t) => new Date(t).getTime())));
}

const PHASE_RANK: Record<OrderPhase, number> = { "to-pay": 2, "to-ship": 3, "to-receive": 5, failed: 5, delivered: 6, completed: 6, cancelled: 7 };

/** Needs attention first: an open failed delivery, then cash to record, then each phase in turn; oldest first within. */
export function deliveryPriority(order: FulfilmentOrder): number {
  const phase = boardPhaseOf(order);
  // Within To ship, an Order still to pack comes before a packed one.
  const rank = order.failedOpen ? 0 : order.cashToRecord ? 1 : PHASE_RANK[phase] + (phase === "to-ship" && order.status === "preparing" ? 1 : 0);
  return rankThenOldest(rank, order.createdAt);
}

/** The Sort menu's choices on Delivery and the Orders board; Priority is the default. */
export const DELIVERY_SORTS: readonly ColumnDef<FulfilmentOrder>[] = [
  { key: PRIORITY, label: "Priority", sortValue: deliveryPriority },
  { key: "order", label: "Order no.", sortValue: (o) => o.id },
  { key: "customer", label: "Customer", sortValue: (o) => o.customerName },
  { key: "placed", label: "Placed", sortValue: (o) => new Date(o.createdAt) },
  { key: "updated", label: "Updated", sortValue: updatedAt },
  { key: "total", label: "Total", sortValue: (o) => o.total },
];

/**
 * The board narrowed by the Filter menu, before the tabs split it, so the tab counts and the board's columns count
 * only what matches. All in the browser: a tick shows in the same frame.
 */
export function useDeliveryFilter(board: FulfilmentBoard) {
  const filter = useFilterChoices();
  const { sort, setSort, defaultSort } = useSortState(PRIORITY_SORT);
  const filtered = useMemo<FulfilmentBoard>(
    () => (filter.count === 0 ? board : { orders: filterByFields(board.orders, DELIVERY_FILTERS, filter.choices) }),
    [board, filter.choices, filter.count],
  );
  /** A tab's or column's Orders in the chosen order. */
  const sorted = (orders: readonly FulfilmentOrder[]) => sortRows(orders, DELIVERY_SORTS, sort);
  /** The filter dropdowns and Sort, for the row above the tabs (laid out as on Customers). */
  const menus = (
    <ListToolbar label="Filter and sort deliveries">
      <FieldFilterMenu fields={DELIVERY_FILTERS} rows={board.orders} state={filter} />
      <SortMenu options={DELIVERY_SORTS} rows={board.orders} value={sort} defaultSort={defaultSort} onChange={setSort} />
    </ListToolbar>
  );
  return { filter, filtered, sorted, menus };
}
