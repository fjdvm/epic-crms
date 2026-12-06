import { COD_ENABLED } from "./payment-methods";

export const STEPS: { title: string; note: string }[] = [
  { title: "Customer pays online", note: "GCash, Maya or bank on Xendit's page at checkout" },
  { title: "Xendit confirms", note: "The Order is marked paid and the Customer is emailed a receipt" },
  { title: "Staff prepare the Order", note: "No proof to check: manual payment proofs are retired" },
];

/** The page's subtitle, shared with the loading skeleton. */
export const PAYMENTS_SUBTITLE = COD_ENABLED
  ? "Every line from Xendit (payments, payouts, refunds and top-ups) and the Cash on Delivery collected, for the chosen period, with Xendit's live balance. Cash on Delivery still to collect shows as Pending."
  : "Every line from Xendit (payments, payouts, refunds and top-ups), for the chosen period, with Xendit's live balance.";

/** The money cards, as the loading skeleton labels them. */
export const MONEY_CARDS = ["Top up", ...(COD_ENABLED ? ["COD payments"] : []), "Online payments", "Balance"];
