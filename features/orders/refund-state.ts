import type { RefundRow, RefundState } from "./refunds";

/** Where a refund stands, in words and colour, as the Refund tab shows it. */
export const REFUND_STATE_LABEL: Record<RefundState, string> = {
  "waiting-destination": "Waiting for the Customer's account", pending: "On its way", succeeded: "Sent", failed: "Failed", "manual-done": "Sent by hand",
};
export const REFUND_STATE_TONE: Record<RefundState, string> = {
  "waiting-destination": "border-[#fde68a] bg-[#fffbeb] text-[#8a5a00]", pending: "border-[#c7d2fe] bg-[#eef2ff] text-[#3730a3]",
  succeeded: "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]", failed: "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]",
  "manual-done": "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]",
};
/** Refunds recorded before the storefront tracked a status were sent by hand. */
export const refundState = (r: RefundRow): RefundState => r.status ?? "manual-done";
