import { COD_ENABLED } from "./payment-methods";

export const STEPS: { title: string; note: string }[] = [
  { title: "Customer pays online", note: "GCash, Maya or bank on Xendit's page at checkout" },
  { title: "Xendit confirms", note: "The Order is marked paid and the Customer is emailed a receipt" },
  { title: "Staff prepare the Order", note: "No proof to check: manual payment proofs are retired" },
];

/** The page's subtitle, shared with the loading skeleton. */
export const PAYMENTS_SUBTITLE = COD_ENABLED
  ? "The shop's own log of payments, refunds, payouts and top-ups, and the Cash on Delivery collected, for the chosen period. Lines from Xendit and its balance are as of the last Sync with Xendit. Cash on Delivery still to collect shows as Pending."
  : "The shop's own log of payments, refunds, payouts and top-ups for the chosen period. Lines from Xendit and its balance are as of the last Sync with Xendit.";

/** The money cards, as the loading skeleton labels them. */
export const MONEY_CARDS = ["Balance from Payment Gateway", "Online payments", ...(COD_ENABLED ? ["COD payments"] : []), "Total payments"];
