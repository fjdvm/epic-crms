import type { FulfilmentOrder } from "./fulfilment";

/** The Delivery detail page for one Order. */
export const deliveryHref = (id: number) => `/delivery/${id}`;

export const DELIVERY_COLUMNS: { key: string; header: string; className: string }[] = [
  { key: "order", header: "Order", className: "flex-[1_1_80px]" },
  { key: "customer", header: "Customer", className: "min-w-0 flex-[2_1_150px]" },
  { key: "items", header: "Items", className: "min-w-0 flex-[3_1_200px]" },
  { key: "courier", header: "Courier", className: "min-w-0 flex-[2_1_160px]" },
  { key: "rider", header: "Rider", className: "min-w-0 flex-[2_1_130px]" },
  { key: "status", header: "Status", className: "flex-[2_1_170px]" },
  { key: "updated", header: "Updated", className: "flex-[1_1_100px] justify-end" },
];

/** How the Order is booked: through the app (Book Lalamove now, before 2026-12-13), by a pasted link, or not yet. */
export function bookingLabel(order: Pick<FulfilmentOrder, "courier" | "lalamove">): string {
  if (order.lalamove) return "Booked in CREOMS";
  if (order.courier) return order.courier.trackingUrl ? "Manual link" : "Manual, no link";
  return "Not booked yet";
}

