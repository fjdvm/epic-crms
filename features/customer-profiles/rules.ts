import type postgres from "postgres";

/**
 * Order statuses whose totals count toward a Customer's Total spent and the Dashboard's Sales. Pickup's
 * `ready for pickup` and `collected` are the same milestones as Delivery's `dispatched` and `delivered`.
 */
export const PAID_OR_FULFILLED = ["paid", "preparing", "dispatched", "ready for pickup", "delivered", "collected", "received"];

export interface OrderAmounts {
  status: string;
  subtotalInCentavos: number;
  deliveryFeeInCentavos: number | null;
  /** The total Staff confirmed (after any discount), saved once at confirmation; null before then. */
  totalInCentavos?: number | null;
}

/** What the Customer is charged: the total saved at confirmation, or subtotal plus Delivery fee before then. */
export const orderTotal = (o: OrderAmounts): number => o.totalInCentavos ?? o.subtotalInCentavos + (o.deliveryFeeInCentavos ?? 0);

/** The same Order total in SQL, for the orders table (or its alias) named `table`. */
export const orderTotalSql = (sql: postgres.Sql, table: string) =>
  sql`coalesce(${sql(table)}.total_in_centavos, ${sql(table)}.subtotal_in_centavos + coalesce(${sql(table)}.delivery_fee_in_centavos, 0))`;

/** Gross Order contribution to Total spent; profile reads additionally subtract Refunded Returns. */
export function totalSpent(orders: OrderAmounts[]): number {
  return orders.filter((o) => PAID_OR_FULFILLED.includes(o.status)).reduce((sum, o) => sum + orderTotal(o), 0);
}

/** A Customer is a person whose auth user has a verified email; everyone else is a Lead. */
export function isCustomer(authUser: { emailVerified: boolean } | null): boolean {
  return authUser?.emailVerified === true;
}

export type Stage = "new" | "first-order" | "repeat" | "at-risk" | "lost";

export const AT_RISK_AFTER_DAYS = 60;
export const LOST_AFTER_DAYS = 120;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A Customer whose last Order is at or before these instants is At risk / Lost. */
export function stageCutoffs(now: Date): { atRiskBefore: Date; lostBefore: Date } {
  return {
    atRiskBefore: new Date(now.getTime() - AT_RISK_AFTER_DAYS * DAY_MS),
    lostBefore: new Date(now.getTime() - LOST_AFTER_DAYS * DAY_MS),
  };
}

/**
 * Stage of a Customer. `orders` and `lastOrder` ignore cancelled Orders: a cancelled Order is
 * not an Order the Customer made for Stage purposes.
 */
export function stageOf(customer: { orders: number; lastOrder: Date | null }, now: Date): Stage {
  if (customer.orders === 0 || !customer.lastOrder) return "new";

  const { atRiskBefore, lostBefore } = stageCutoffs(now);
  if (customer.lastOrder <= lostBefore) return "lost";
  if (customer.lastOrder <= atRiskBefore) return "at-risk";

  return customer.orders === 1 ? "first-order" : "repeat";
}

export const STAGE_LABELS: Record<Stage, string> = {
  new: "New",
  "first-order": "First order",
  repeat: "Repeat",
  "at-risk": "At risk",
  lost: "Lost",
};

/** Payment status of an Order, derived from its status: there is no stored payment status. */
export function paymentStatusOf(status: string): "Paid" | "Unpaid" | "Cancelled" {
  if (status === "cancelled") return "Cancelled";

  return PAID_OR_FULFILLED.includes(status) ? "Paid" : "Unpaid";
}

const ORDER_LABELS: Record<string, string> = {
  delivery: "Delivery",
  qrph: "QR Ph",
  gcash: "GCash",
  maya: "Maya",
  "bank-transfer": "Bank transfer",
  "cash-on-delivery": "Cash on delivery",
};

/** Display text for an Order status, fulfillment method or payment method. */
export function orderLabel(value: string): string {
  if (ORDER_LABELS[value]) return ORDER_LABELS[value];

  const spaced = value.replace(/-/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
