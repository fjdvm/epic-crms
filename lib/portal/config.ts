export const SESSION_COOKIE = "creoms_session";
export const HANDOFF_COOKIE = "creoms_handoff";
export const CALLBACK_PATH = "/api/portal/callback";
export const LOGIN_PATH = "/api/portal/login";
export const SIGNING_IN_PATH = "/signing-in";
export const LOGOUT_PATH = "/api/portal/logout";
export const NO_ACCESS_PATH = "/no-access";
export const UNAVAILABLE_PATH = "/unavailable";
/*
 * The Portal's CREOMS Modules mirror the sidebar groups (owner's decision, 2026-11-29): Overview (stored as
 * "Dashboard"), Customer Profiles, Orders, Products & Stocks, Payments, Fulfilment, Returns, Customer Support
 * (stored as "Tickets") and Management. The stored names stay; the Portal shows the sidebar labels.
 */
/** Overview: Summary, and AI insights for Manager-level Roles. */
export const DASHBOARD_MODULE = "Dashboard";
export const CUSTOMER_PROFILES_MODULE = "Customer Profiles";
/** Customer Support: Tickets and Conversations, and the Ticket reports for Manager-level Roles. */
export const TICKETS_MODULE = "Tickets";
export const ORDERS_MODULE = "Orders";
/** The Products & Stocks page and its product edits. */
export const PRODUCTS_STOCKS_MODULE = "Products & Stocks";
export const PAYMENTS_MODULE = "Payments";
export const FULFILMENT_MODULE = "Fulfilment";
export const RETURNS_MODULE = "Returns";
/** Management: Approvals and Commerce Settings. Manager-level Roles only (Admin included); Staff never hold it. */
export const MANAGEMENT_MODULE = "Management";

/*
 * Areas inside a Module. They are not Portal Modules: each opens to whoever holds the Module in AREAS, and the
 * Manager-only ones (MANAGER_AREAS) only to a Manager-level Role. Their names stay as the audit and notification labels.
 */
/** Feedback, inside AI insights (Overview). Open to Staff too (owner's decision, 2026-11-30). */
export const FEEDBACK_MODULE = "Feedback";
/** The Senior/PWD ID checks, inside Approvals (Management). */
export const SENIOR_PWD_MODULE = "Senior/PWD";
/** The Ticket reports, inside Customer Support. */
export const REPORTS_MODULE = "Reports";
/** Each Manager-only area and the Module it lives in. */
export const MANAGER_AREAS: Readonly<Record<string, string>> = {
  [SENIOR_PWD_MODULE]: MANAGEMENT_MODULE,
  [REPORTS_MODULE]: TICKETS_MODULE,
};
/** Every area and the Module it lives in. */
export const AREAS: Readonly<Record<string, string>> = { [FEEDBACK_MODULE]: DASHBOARD_MODULE, ...MANAGER_AREAS };
/** The Order detail page opens for Staff with any of these. */
export const ORDER_DETAIL_MODULES = [ORDERS_MODULE, PAYMENTS_MODULE, FULFILMENT_MODULE, RETURNS_MODULE];
/** Data Modules checked by both the Dashboard page and its PDF export. */
export const DASHBOARD_DATA_MODULES = [
  ORDERS_MODULE, PAYMENTS_MODULE, FULFILMENT_MODULE, TICKETS_MODULE,
  RETURNS_MODULE, FEEDBACK_MODULE, CUSTOMER_PROFILES_MODULE,
];

function required(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is not set; see .env.example`);
  }

  return value;
}

/**
 * CREOMS's public origin. Redirects must be built from this, never from `request.url`: behind the
 * container proxy `request.url` carries the bind address (https://0.0.0.0:3000), not the public host.
 */
export function appUrl(): string {
  return (process.env.CREOMS_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

export function portalConfig() {

  const portalUrl = required("PORTAL_URL").replace(/\/$/, "");

  return {
    portalUrl,
    systemName: process.env.PORTAL_SYSTEM_NAME ?? "CRMS",
    systemSecret: required("PORTAL_SYSTEM_SECRET"),
    logoutUrl: `${portalUrl}/logout`,
    callbackUrl: `${appUrl()}${CALLBACK_PATH}`,
  };
}
