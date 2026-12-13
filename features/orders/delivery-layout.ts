import type { FulfilmentOrder } from "./fulfilment";

/** The Delivery detail page for one Order. */
export const deliveryHref = (id: number) => `/delivery/${id}`;

export const DELIVERY_COLUMNS: { key: string; header: string; className: string }[] = [
  { key: "order", header: "Order", className: "min-w-0 flex-[1_1_0%]" },
  { key: "customer", header: "Customer", className: "min-w-0 flex-[1_1_0%]" },
  { key: "items", header: "Items", className: "min-w-0 flex-[1_1_0%]" },
  { key: "courier", header: "Courier", className: "min-w-0 flex-[1_1_0%]" },
  { key: "rider", header: "Rider", className: "min-w-0 flex-[1_1_0%]" },
  { key: "status", header: "Status", className: "min-w-0 flex-[1_1_0%]" },
  { key: "updated", header: "Updated", className: "min-w-0 flex-[1_1_0%] justify-end" },
];

/** How the Order is booked: through the app (Book Lalamove now, before 2026-12-13), by a pasted link, or not yet. */
export function bookingLabel(order: Pick<FulfilmentOrder, "courier" | "lalamove">): string {
  if (order.lalamove) return "Booked in CREOMS";
  if (order.courier) return order.courier.trackingUrl ? "Manual link" : "Manual, no link";
  return "Not booked yet";
}

