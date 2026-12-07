import {
  CUSTOMER_PROFILES_MODULE,
  DASHBOARD_MODULE,
  FEEDBACK_MODULE,
  FULFILMENT_MODULE,
  MANAGEMENT_MODULE,
  ORDERS_MODULE,
  PAYMENTS_MODULE,
  PRODUCTS_STOCKS_MODULE,
  RETURNS_MODULE,
  TICKETS_MODULE,
} from "./config";

/** The AI Insights page. Part of the Dashboard Module, opened only by Manager-level Roles and Admin. */
export const AI_INSIGHTS_PAGE = "/dashboard/ai-insights";

/** The first of the shop's Settings tabs. It stands for them all: the other shop tabs open for the same people. */
export const COMMERCE_SETTINGS_PAGE = "/settings/orders";

/**
 * Every CREOMS page belongs to exactly one Module or Manager-only area, in the order `/` tries them. The Feedback
 * entry is not in the sidebar; it marks who may see those notifications and open old links.
 */
export const pages = [
  { href: "/dashboard", module: DASHBOARD_MODULE },
  { href: "/customer-profiles", module: CUSTOMER_PROFILES_MODULE },
  { href: "/orders", module: ORDERS_MODULE },
  { href: "/orders/stock", module: PRODUCTS_STOCKS_MODULE },
  { href: "/transactions", module: PAYMENTS_MODULE },
  { href: "/delivery", module: FULFILMENT_MODULE },
  { href: "/refund-requests", module: RETURNS_MODULE },
  { href: "/tickets", module: TICKETS_MODULE },
  { href: "/conversations", module: TICKETS_MODULE },
  { href: "/feedback", module: FEEDBACK_MODULE },
  { href: "/approvals", module: MANAGEMENT_MODULE },
  { href: COMMERCE_SETTINGS_PAGE, module: MANAGEMENT_MODULE },
] as const;
