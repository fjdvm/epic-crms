import { COD_ENABLED } from "./payment-methods";

/** The page's subtitle, shared with the loading skeleton. */
export const PAYMENTS_SUBTITLE = COD_ENABLED
  ? "Payments, refunds, payouts and Cash on Delivery · Xendit as of last Sync"
  : "Payments, refunds and payouts · Xendit as of last Sync";

/** The money cards, as the loading skeleton labels them. */
export const MONEY_CARDS = ["Balance from Payment Gateway", "Online payments", ...(COD_ENABLED ? ["COD payments"] : []), "Total payments"];
