import {
  CUSTOMER_PROFILES_MODULE, DASHBOARD_MODULE, FULFILMENT_MODULE, MANAGEMENT_MODULE, ORDERS_MODULE, PAYMENTS_MODULE,
  PRODUCTS_STOCKS_MODULE, RETURNS_MODULE, TICKETS_MODULE,
} from "@/lib/portal/config";

export const REPORT_IDS = ["summary", "customers", "orders", "products", "transactions", "delivery", "refund-requests", "support", "approvals"] as const;
export type ReportId = (typeof REPORT_IDS)[number];

export interface ReportKind {
  id: ReportId;
  /** The button and the PDF's title. */
  label: string;
  title: string;
  /** What the report holds, under the button. */
  description: string;
  /** The Module a person must hold to download it. */
  module: string;
}

/**
 * The printable reports in Settings › Reports (owner's request, 2026-12-08), in sidebar order. Summary and AI insights
 * are one report, and so are Tickets and Conversations. They replace the Export buttons on Summary, AI insights and
 * Transactions.
 */
export const REPORTS: readonly ReportKind[] = [
  { id: "summary", label: "Summary & AI insights", title: "Summary and AI insights", description: "The Summary figures, then the latest AI insights.", module: DASHBOARD_MODULE },
  { id: "customers", label: "Customers", title: "Customers report", description: "New Customers and who ordered, with their spend.", module: CUSTOMER_PROFILES_MODULE },
  { id: "orders", label: "Orders", title: "Orders report", description: "Every Order placed, by status and payment method.", module: ORDERS_MODULE },
  { id: "products", label: "Products", title: "Products report", description: "What sold, by product and size, and what is off sale.", module: PRODUCTS_STOCKS_MODULE },
  { id: "transactions", label: "Transactions", title: "Transactions report", description: "Payments, refunds and payouts from the saved ledger.", module: PAYMENTS_MODULE },
  { id: "delivery", label: "Delivery", title: "Delivery report", description: "Deliveries, Lalamove bookings and failed deliveries.", module: FULFILMENT_MODULE },
  { id: "refund-requests", label: "Refund requests", title: "Refund requests report", description: "Refund requests by status and reason, with amounts.", module: RETURNS_MODULE },
  { id: "support", label: "Tickets & Conversations", title: "Tickets and Conversations report", description: "Tickets opened, their status, and the messages sent.", module: TICKETS_MODULE },
  { id: "approvals", label: "Approvals", title: "Approvals report", description: "Requests for approval and who decided them.", module: MANAGEMENT_MODULE },
];

export const reportById = (id: unknown) => REPORTS.find((report) => report.id === id) ?? null;
