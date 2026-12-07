import { DASHBOARD_MODULE, FULFILMENT_MODULE, MANAGEMENT_MODULE, ORDERS_MODULE, PAYMENTS_MODULE, RETURNS_MODULE, TICKETS_MODULE } from "@/lib/portal/config";

import type { NotificationKind } from "./notifications";

export type EmailCategory = "tickets" | "orders" | "returns" | "delivery" | "approvals" | "unusual-activity" | "conflicts";

/** Who is asking: the Portal Modules they hold and whether their Role is Manager-level. */
export interface EmailHolder {
  modules: readonly string[];
  manager: boolean;
}

/**
 * The categories a person can mute on the "Email notifications" page (#924), in the order the page lists them. Each is
 * shown only to someone holding a Module it covers; the Manager-only ones also need a Manager-level Role.
 */
export const EMAIL_CATEGORIES: readonly {
  id: EmailCategory;
  label: string;
  description: string;
  shownTo: (holder: EmailHolder) => boolean;
}[] = [
  { id: "tickets", label: "Tickets", description: "New Tickets and Messages, Tickets moved to or from you, escalations, Tickets sent back and missed Service levels.",
    shownTo: (h) => h.modules.includes(TICKETS_MODULE) },
  { id: "orders", label: "Orders & cancellations", description: "Orders left unconfirmed too long and Customer cancellation requests.",
    shownTo: (h) => h.modules.includes(ORDERS_MODULE) },
  { id: "returns", label: "Returns", description: "New Return requests and goods back for a QA check.",
    shownTo: (h) => h.modules.includes(RETURNS_MODULE) },
  { id: "delivery", label: "Delivery", description: "Lalamove bookings with no rider, failed deliveries and late deliveries.",
    shownTo: (h) => h.modules.includes(FULFILMENT_MODULE) || (h.manager && h.modules.includes(ORDERS_MODULE)) },
  { id: "approvals", label: "Approvals", description: "Requests waiting for a Manager, payment reviews and low Feedback.",
    shownTo: (h) => h.manager && [MANAGEMENT_MODULE, PAYMENTS_MODULE, DASHBOARD_MODULE].some((m) => h.modules.includes(m)) },
  { id: "unusual-activity", label: "Unusual activity", description: "A Returns spike on one product, Failed deliveries piling up, and cancel requests or refunds waiting too long, checked every 15 minutes.",
    shownTo: (h) => [RETURNS_MODULE, FULFILMENT_MODULE].some((m) => h.modules.includes(m)) || (h.manager && [ORDERS_MODULE, PAYMENTS_MODULE].some((m) => h.modules.includes(m))) },
  { id: "conflicts", label: "Conflicts & money", description: "Payments, refunds or courier states that disagree with CREOMS.",
    shownTo: (h) => h.manager && [PAYMENTS_MODULE, FULFILMENT_MODULE, ORDERS_MODULE].some((m) => h.modules.includes(m)) },
];

/**
 * The category each in-app alert is emailed under; null is never emailed. New Order and New Customer alerts are not
 * emailed (too frequent, or nothing to act on). A new Customer Message is emailed once per unread burst (#917).
 */
export const EMAIL_CATEGORY_OF: Readonly<Record<NotificationKind, EmailCategory | null>> = {
  "new-customer": null,
  "order-placed": null,
  "order-free-delivery": null,
  "order-delivery-fee": null,
  "ticket-message": "tickets",
  "ticket-new": "tickets",
  "ticket-not-fixed": "tickets",
  "ticket-reassigned": "tickets",
  "ticket-escalated": "tickets",
  "ticket-sent-back": "tickets",
  "ticket-sla-missed": "tickets",
  "order-overdue": "orders",
  "order-payment-proof": "orders",
  "payment-review": "approvals",
  "payment-review-overdue": "approvals",
  "feedback-low": "approvals",
  "return-requested": "returns",
  "delivery-no-rider": "delivery",
  "delivery-failed": "delivery",
  "delivery-late": "delivery",
  "payment-conflict": "conflicts",
  "refund-failed": "conflicts",
  "courier-conflict": "conflicts",
  "unusual-activity": "unusual-activity",
};

/**
 * Manager alert emails (#918): these categories go only to Manager-level Roles, even when Staff see the alert in the bell.
 * Unusual activity (#921) follows its card's Module instead: Staff holding Returns or Fulfilment get those cards too.
 */
export const MANAGER_EMAIL_CATEGORIES: readonly EmailCategory[] = ["approvals", "conflicts"];

export const EMAILED_KINDS = (Object.keys(EMAIL_CATEGORY_OF) as NotificationKind[]).filter((kind) => EMAIL_CATEGORY_OF[kind] !== null);

export function isEmailCategory(value: unknown): value is EmailCategory {
  return EMAIL_CATEGORIES.some((c) => c.id === value);
}

export function emailCategoryLabel(id: EmailCategory): string {
  return EMAIL_CATEGORIES.find((c) => c.id === id)!.label;
}
