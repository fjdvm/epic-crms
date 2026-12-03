/** Which cancel modal asked: the wording differs for a rejection, a refund and a dispatched Order. */
export const CANCEL_REASON_KINDS = ["cancel", "cancel-paid", "dispatched", "reject"] as const;
export type CancelReasonKind = (typeof CANCEL_REASON_KINDS)[number];

/** The storefront keeps at most 500 characters of plain text. */
export const REASON_LIMIT = 500;
export const DRAFT_UNAVAILABLE = "AI couldn't write a reason right now. Write it by hand.";
