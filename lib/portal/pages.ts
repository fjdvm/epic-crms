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
  SENIOR_PWD_MODULE,
  TICKETS_MODULE,
} from "./config";

/** The ID checks group on Approvals; the old Senior/PWD checks tab was folded into it. */
export const APPROVALS_ID_CHECKS = "/approvals?type=id-check";

/** The Senior/PWD review pages. Not in the sidebar: the ID checks live in Approvals, for Manager-level Roles. */
export const SENIOR_PWD_PAGE = "/customer-profiles/senior-pwd";

/** The AI Insights page. Part of the Dashboard Module, opened only by Manager-level Roles and Admin. */
export const AI_INSIGHTS_PAGE = "/dashboard/ai-insights";

/**
 * Every CREOMS page belongs to exactly one Module or Manager-only area, in the order `/` tries them. The Senior/PWD
 * and Feedback entries are not in the sidebar; they mark who may see those notifications and open old links.
 */
export const pages = [
  { href: "/dashboard", module: DASHBOARD_MODULE },
  { href: "/customer-profiles", module: CUSTOMER_PROFILES_MODULE },
  { href: SENIOR_PWD_PAGE, module: SENIOR_PWD_MODULE },
  { href: "/orders", module: ORDERS_MODULE },
  { href: "/orders/stock", module: PRODUCTS_STOCKS_MODULE },
  { href: "/transactions", module: PAYMENTS_MODULE },
  { href: "/delivery", module: FULFILMENT_MODULE },
  { href: "/returns", module: RETURNS_MODULE },
  { href: "/tickets", module: TICKETS_MODULE },
  { href: "/conversations", module: TICKETS_MODULE },
  { href: "/feedback", module: FEEDBACK_MODULE },
  { href: "/approvals", module: MANAGEMENT_MODULE },
  { href: "/management/commerce-settings", module: MANAGEMENT_MODULE },
] as const;
