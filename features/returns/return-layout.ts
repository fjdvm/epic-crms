/**
 * The Figma frame's columns; they share the table width in proportion, so the rows fill the card edge to
 * edge. The last column ends flush with the card's padding.
 */
export const COLUMNS: { key: string; header: string; className: string; align?: "right" }[] = [
  { key: "return", header: "Return", className: "min-w-0 flex-[1_1_0%]" },
  // Owner's request, 2026-12-13: a paid Order's cancellation is a refund request too, so each row says what it is for.
  { key: "type", header: "Type", className: "min-w-0 flex-[1_1_0%]" },
  { key: "customer", header: "Customer", className: "min-w-0 flex-[1_1_0%]" },
  { key: "order", header: "Order", className: "min-w-0 flex-[1_1_0%]" },
  { key: "items", header: "Items", className: "min-w-0 flex-[1_1_0%]" },
  { key: "resolution", header: "Resolution", className: "min-w-0 flex-[1_1_0%]" },
  { key: "status", header: "Status", className: "min-w-0 flex-[1_1_0%]" },
  { key: "requested", header: "Requested", className: "min-w-0 flex-[1_1_0%] justify-end", align: "right" },
];

export const HEAD = "flex items-start overflow-clip";
/** Header and rows: the columns spread across the card, edge to edge. */
export const ROW = "flex w-full items-center justify-between";
export const CELL = "flex items-start overflow-clip text-sm leading-[normal] text-[#1f1a2e]";
