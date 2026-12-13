import { REASON_LIMIT } from "./cancel-reason-kinds";

/**
 * Why the shop cancels an Order or a delivery (owner's request, 2026-12-13): one reason from this list, plus a note,
 * which Other needs. The storefront keeps the same list (`lib/orders/cancel-reasons.ts` there) and shows the Customer
 * the reason on My orders and in the email. The reason travels and is stored as one text, "Label" or "Label: note",
 * so every older reader keeps working and the label can be read back from the start of the text.
 */
export const CANCEL_REASONS = [
  { code: "customer-asked", label: "Customer asked to cancel" },
  { code: "address", label: "Wrong or incomplete address" },
  { code: "courier", label: "Courier problem" },
  { code: "stock", label: "Item damaged or out of stock" },
  { code: "payment", label: "Payment problem" },
  { code: "other", label: "Other" },
] as const;

export type CancelReasonCode = (typeof CANCEL_REASONS)[number]["code"];

const BY_CODE = new Map<string, (typeof CANCEL_REASONS)[number]>(CANCEL_REASONS.map((reason) => [reason.code, reason]));

export const isCancelReasonCode = (value: unknown): value is CancelReasonCode => typeof value === "string" && BY_CODE.has(value);

/** The most a note may hold once the label and ": " are in front, so the whole reason fits the storefront's limit. */
export const noteLimit = (code: CancelReasonCode) => REASON_LIMIT - BY_CODE.get(code)!.label.length - 2;

/** Other needs a note; every other reason may go without one. */
export const noteRequired = (code: CancelReasonCode | null) => code === "other";

/** The reason as it is sent and stored: "Label", or "Label: note". */
export function composeCancelReason(code: CancelReasonCode, note: string): string {
  const label = BY_CODE.get(code)!.label;
  const trimmed = note.trim();
  return trimmed ? `${label}: ${trimmed}` : label;
}

/** Whether a picked reason and its note can be sent. */
export function cancelReasonReady(code: CancelReasonCode | null, note: string): boolean {
  if (!code) return false;
  const trimmed = note.trim();
  if (noteRequired(code) && !trimmed) return false;
  return trimmed.length <= noteLimit(code);
}

/**
 * Reads a stored reason back into its list entry and note; null when it does not start with a label from the list
 * (an older free-text reason, or a Customer's own words).
 */
export function parseCancelReason(text: string | null | undefined): { code: CancelReasonCode; label: string; note: string } | null {
  const value = (text ?? "").trim();
  for (const reason of CANCEL_REASONS) {
    if (value === reason.label) {
      return reason.code === "other" ? null : { code: reason.code, label: reason.label, note: "" };
    }
    if (value.startsWith(`${reason.label}: `)) {
      const note = value.slice(reason.label.length + 2).trim();
      return note || reason.code !== "other" ? { code: reason.code, label: reason.label, note } : null;
    }
  }
  return null;
}

/** The server's check: a shop cancellation's reason must come from the list (with a note for Other). */
export function validShopCancelReason(text: string): boolean {
  return parseCancelReason(text) !== null;
}
