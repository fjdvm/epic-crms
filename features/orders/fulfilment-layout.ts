import { COD_ENABLED } from "./payment-methods";

/**
 * The Orders page's All board, left to right; each is also a tab. Completed also holds Delivered Orders (`ordersInColumn`).
 * Failed and Cancelled Orders have their own tabs.
 */
export const ORDER_BOARD_COLUMNS = [
  { key: "to-pay", label: "To pay" },
  { key: "to-ship", label: "To ship" },
  { key: "to-receive", label: "To receive" },
  { key: "completed", label: "Completed" },
] as const;

/** The Delivery page's All active board: nothing there is To pay. Completed also holds Delivered Orders. */
export const DELIVERY_BOARD_COLUMNS = [
  { key: "to-ship", label: "To ship" },
  { key: "to-receive", label: "To receive" },
  { key: "completed", label: "Completed" },
] as const;

/** Shared by the board and its loading skeleton, so nothing shifts when the Orders arrive. */
export const PAGE_FRAME = "flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-4 py-7 sm:px-8";
const COLUMNS_BASE = "grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2.5";
/** Written out per count so Tailwind sees each class. */
export const COLUMNS_FRAME = `${COLUMNS_BASE} grid-cols-4`;
export const COLUMNS_FRAME_3 = `${COLUMNS_BASE} grid-cols-3`;
export const COLUMN_FRAME = "flex min-h-0 min-w-0 flex-col rounded-xl bg-[#efebf4] p-2 leading-[normal]";

/** The Figma "What each move triggers" card, saying only what the storefront really does. */
export const RULES: { move: string; effect: string }[] = [
  { move: "To pay → To ship", effect: COD_ENABLED ? "Paid online through Xendit, or a Cash on Delivery Order confirmed by Staff on the Order" : "Paid online through Xendit" },
  { move: "To ship: To pack → Packed → To receive", effect: "Staff with the Orders Module can cancel it until it is dispatched; dispatch needs the courier and its share link" },
  { move: "To receive → Completed", effect: "The Customer is emailed and the card shows Delivered until they receive it or the Return window closes; Feedback request 2 days later" },
];

/** What a board tab or column leaves out, said where it shows. The list view has every Order. */
export function boardNote(tab: string): string | null {
  if (tab === "completed") return "Completed shows the last 7 days.";
  if (tab === "cancelled") return "Cancelled shows Orders placed in the last 30 days. The list view has every Order.";
  if (tab === "returns") return "Returns shows Returns asked in the last 30 days. The list view has every Order.";
  if (tab === "all") return "Completed shows the last 7 days; Cancelled the last 30.";
  return null;
}
