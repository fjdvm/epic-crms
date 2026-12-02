"use client";

import { useMemo } from "react";

import { useFilterChoices } from "@/components/shared/table-controls/filter-menu";
import { orderLabel } from "@/features/customer-profiles/rules";
import { filterByFields, type FilterField } from "@/lib/table/sort-filter";

import { lalamoveStatusLabel, type FulfilmentBoard, type FulfilmentOrder } from "./fulfilment";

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
    { value: "cash", label: "Cash to record" },
  ], value: (o) => (o.failedOpen ? "failed" : o.cashToRecord ? "cash" : null) },
  { key: "customer", label: "Customer", value: (o) => o.customerName },
];

/**
 * The board narrowed by the Filter menu, before the tabs split it, so the tab counts and the board's columns count
 * only what matches. All in the browser: a tick shows in the same frame.
 */
export function useDeliveryFilter(board: FulfilmentBoard) {
  const filter = useFilterChoices();
  const filtered = useMemo<FulfilmentBoard>(
    () => (filter.count === 0 ? board : { orders: filterByFields(board.orders, DELIVERY_FILTERS, filter.choices) }),
    [board, filter.choices, filter.count],
  );
  return { filter, filtered };
}
