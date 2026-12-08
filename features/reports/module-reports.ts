import type postgres from "postgres";

import { ACTION_LABELS } from "@/features/approvals/view";
import type { ApprovalAction } from "@/features/approvals/workflow";
import { orderLabel } from "@/features/customer-profiles/rules";
import { returnLabel } from "@/features/returns/refund-record";
import type { ReturnStatus } from "@/features/returns/returns";
import { STATUS_LABELS as TICKET_STATUS_LABELS } from "@/features/tickets/status";
import type { TicketStatus } from "@/features/tickets/tickets";
import { customerNameSql } from "@/lib/deleted-customer";
import { manilaDate, manilaTimestamp, percentChange, pesos, type BrandedPdf, type Row } from "@/lib/export/pdf-template";

import type { ReportRange } from "./range";

/**
 * The reports Settings › Reports adds for each sidebar page (owner's request, 2026-12-08). Each reads only its own
 * Module's records inside the chosen dates and draws them into the shared template. Read-only: nothing here changes data.
 */
type Sql = postgres.Sql;
const n = (value: unknown) => Number(value ?? 0);
const when = (value: Date | string | null) => value ? manilaTimestamp.format(new Date(value)) : "—";
const day = (value: Date | string | null) => value ? manilaDate.format(new Date(value)) : "—";
const plural = (count: number, word: string) => `${count.toLocaleString("en-PH")} ${word}${count === 1 ? "" : "s"}`;
/** A long list is cut here; the count above it is always the whole. */
const LIST_LIMIT = 300;
const more = (pdf: BrandedPdf, shown: number, total: number) => {
  if (total > shown) pdf.line(`Showing the first ${shown} of ${total}. Pick shorter dates to list them all.`, true);
};
const vsPrevious = (current: number, previous: number, format: (v: number) => string = String) =>
  ({ change: percentChange(current, previous), note: `vs previous period (${format(previous)})` });

/** Orders that count as sales: placed in the dates and not cancelled. */
const COUNTED = `status <> 'cancelled'`;

export async function drawCustomersReport(pdf: BrandedPdf, sql: Sql, range: ReportRange) {
  const [counts] = await sql<{ added: string; added_before: string; buyers: string; buyers_before: string; returning: string }[]>`
    select
      (select count(*) from public.customers where created_at >= ${range.start} and created_at < ${range.end}) as added,
      (select count(*) from public.customers where created_at >= ${range.previous.start} and created_at < ${range.previous.end}) as added_before,
      (select count(distinct customer_id) from public.orders where created_at >= ${range.start} and created_at < ${range.end} and ${sql.unsafe(COUNTED)}) as buyers,
      (select count(distinct customer_id) from public.orders where created_at >= ${range.previous.start} and created_at < ${range.previous.end} and ${sql.unsafe(COUNTED)}) as buyers_before,
      (select count(distinct o.customer_id) from public.orders o where o.created_at >= ${range.start} and o.created_at < ${range.end} and o.${sql.unsafe(COUNTED)}
        and exists (select 1 from public.orders p where p.customer_id = o.customer_id and p.created_at < ${range.start} and p.${sql.unsafe(COUNTED)})) as returning`;
  pdf.kpis([
    { label: "New Customers", value: String(n(counts.added)), ...vsPrevious(n(counts.added), n(counts.added_before)) },
    { label: "Buyers", value: String(n(counts.buyers)), ...vsPrevious(n(counts.buyers), n(counts.buyers_before)) },
    { label: "Returning Buyers", value: String(n(counts.returning)), note: "ordered before these dates too" },
  ]);
  const buyers = await sql<{ name: string; email: string | null; orders: string; spend: string; last: Date }[]>`
    select ${sql.unsafe(customerNameSql("c"))} as name, case when to_jsonb(c)->>'deleted_at' is null then c.email end as email,
      count(*) as orders, sum(o.total_in_centavos) as spend, max(o.created_at) as last
    from public.orders o join public.customers c on c.id = o.customer_id
    where o.created_at >= ${range.start} and o.created_at < ${range.end} and o.${sql.unsafe(COUNTED)}
    group by c.id, name, email order by spend desc nulls last limit ${LIST_LIMIT}`;
  pdf.section("Buyers", "Customers who placed an Order in these dates (cancelled Orders left out), by spend.");
  if (!buyers.length) pdf.line("No Orders in these dates.", true);
  else pdf.table(["Customer", "Email", "Orders", "Spend", "Last Order"],
    buyers.map((b) => [b.name, b.email ?? "—", String(n(b.orders)), pesos(n(b.spend)), day(b.last)]),
    { widths: [0.26, 0.3, 0.1, 0.16, 0.18], right: [2, 3] });
  more(pdf, buyers.length, n(counts.buyers));
  const added = await sql<{ name: string; email: string | null; created_at: Date }[]>`
    select ${sql.unsafe(customerNameSql("c"))} as name, case when to_jsonb(c)->>'deleted_at' is null then c.email end as email, c.created_at
    from public.customers c where c.created_at >= ${range.start} and c.created_at < ${range.end} order by c.created_at limit ${LIST_LIMIT}`;
  pdf.section("New Customers", "Accounts made in these dates.");
  if (!added.length) pdf.line("No new Customers in these dates.", true);
  else pdf.table(["Customer", "Email", "Joined"], added.map((c) => [c.name, c.email ?? "—", when(c.created_at)]), { widths: [0.32, 0.4, 0.28] });
  more(pdf, added.length, n(counts.added));
}

export async function drawOrdersReport(pdf: BrandedPdf, sql: Sql, range: ReportRange) {
  const [totals] = await sql<{ orders: string; sales: string; before_orders: string; before_sales: string; cancelled: string }[]>`
    select count(*) filter (where created_at >= ${range.start} and ${sql.unsafe(COUNTED)}) as orders,
      coalesce(sum(total_in_centavos) filter (where created_at >= ${range.start} and ${sql.unsafe(COUNTED)}), 0) as sales,
      count(*) filter (where created_at < ${range.start} and ${sql.unsafe(COUNTED)}) as before_orders,
      coalesce(sum(total_in_centavos) filter (where created_at < ${range.start} and ${sql.unsafe(COUNTED)}), 0) as before_sales,
      count(*) filter (where created_at >= ${range.start} and status = 'cancelled') as cancelled
    from public.orders where created_at >= ${range.previous.start} and created_at < ${range.end}`;
  const orders = n(totals.orders), sales = n(totals.sales);
  pdf.kpis([
    { label: "Orders", value: String(orders), ...vsPrevious(orders, n(totals.before_orders)) },
    { label: "Sales", value: pesos(sales), ...vsPrevious(sales, n(totals.before_sales), pesos) },
    { label: "Average order", value: orders ? pesos(Math.round(sales / orders)) : "—" },
    { label: "Cancelled", value: String(n(totals.cancelled)) },
  ]);
  const by = (column: "status" | "payment_method" | "fulfillment_method") => sql<{ key: string; orders: string; total: string }[]>`
    select ${sql(column)} as key, count(*) as orders, coalesce(sum(total_in_centavos), 0) as total from public.orders
    where created_at >= ${range.start} and created_at < ${range.end} group by 1 order by 2 desc`;
  const [status, method, fulfilment] = await Promise.all([by("status"), by("payment_method"), by("fulfillment_method")]);
  const rows = (list: { key: string; orders: string; total: string }[]) => list.map((r) => [orderLabel(r.key), String(n(r.orders)), pesos(n(r.total))]);
  pdf.pair(
    { title: "By status", head: ["Status", "Orders", "Total"], rows: rows(status), widths: [0.5, 0.2, 0.3], right: [1, 2] },
    { title: "By payment method", head: ["Method", "Orders", "Total"], rows: rows(method), widths: [0.5, 0.2, 0.3], right: [1, 2] },
  );
  pdf.section("By fulfilment");
  pdf.table(["Method", "Orders", "Total"], rows(fulfilment), { widths: [0.5, 0.2, 0.3], right: [1, 2] });
  const list = await sql<{ id: number; created_at: Date; name: string; payment_method: string; fulfillment_method: string; status: string; total_in_centavos: number }[]>`
    select o.id, o.created_at, ${sql.unsafe(customerNameSql("c"))} as name, o.payment_method, o.fulfillment_method, o.status, o.total_in_centavos
    from public.orders o join public.customers c on c.id = o.customer_id
    where o.created_at >= ${range.start} and o.created_at < ${range.end} order by o.created_at limit ${LIST_LIMIT}`;
  pdf.section("Orders", "Every Order placed in these dates, oldest first.");
  if (!list.length) pdf.line("No Orders in these dates.", true);
  else pdf.table(["Order", "Placed", "Customer", "Payment", "Fulfilment", "Status", "Total"],
    list.map((o) => [`#${o.id}`, when(o.created_at), o.name, orderLabel(o.payment_method), orderLabel(o.fulfillment_method), orderLabel(o.status), pesos(n(o.total_in_centavos))]),
    { widths: [0.08, 0.17, 0.2, 0.13, 0.12, 0.14, 0.16], right: [6] });
  more(pdf, list.length, status.reduce((sum, r) => sum + n(r.orders), 0));
}

export async function drawProductsReport(pdf: BrandedPdf, sql: Sql, range: ReportRange) {
  const sold = await sql<{ product: string; size: string; units: string; sales: string; orders: string }[]>`
    select l.product_name as product, l.size_label as size, sum(l.quantity) as units, sum(l.quantity::bigint * l.price_in_centavos) as sales,
      count(distinct l.order_id) as orders
    from public.order_lines l join public.orders o on o.id = l.order_id
    where o.created_at >= ${range.start} and o.created_at < ${range.end} and o.${sql.unsafe(COUNTED)}
    group by 1, 2 order by sales desc`;
  const units = sold.reduce((sum, r) => sum + n(r.units), 0), sales = sold.reduce((sum, r) => sum + n(r.sales), 0);
  pdf.kpis([
    { label: "Units sold", value: units.toLocaleString("en-PH") },
    { label: "Item sales", value: pesos(sales), note: "before delivery fees" },
    { label: "Products sold", value: String(new Set(sold.map((r) => r.product)).size) },
  ]);
  pdf.section("Sold by product and size", "From Orders placed in these dates, cancelled Orders left out.");
  if (!sold.length) pdf.line("Nothing sold in these dates.", true);
  else pdf.table(["Product", "Size", "Orders", "Units", "Sales"],
    [...sold.map((r) => [r.product, r.size, String(n(r.orders)), String(n(r.units)), pesos(n(r.sales))]),
      { cells: ["Total", "", "", String(units), pesos(sales)], style: "total" as const }],
    { widths: [0.36, 0.2, 0.12, 0.12, 0.2], right: [2, 3, 4] });
  const catalogue = await sql<{ product: string; size: string; price: number; available: boolean | null; discontinued: boolean | null }[]>`
    select p.name as product, s.label as size, s.price_in_centavos as price, s.available,
      (to_jsonb(s)->>'discontinued')::boolean as discontinued
    from public.sizes s join public.products p on p.slug = s.product_slug order by p.name, s.price_in_centavos`;
  const off = catalogue.filter((s) => s.discontinued || s.available === false);
  pdf.section("Off sale now", "Sizes not on sale today (unavailable or discontinued). Stock counts live in IMS.");
  if (!off.length) pdf.line("Every size is on sale.", true);
  else pdf.table(["Product", "Size", "Price", "Why"], off.map((s) => [s.product, s.size, pesos(n(s.price)), s.discontinued ? "Discontinued" : "Unavailable"]),
    { widths: [0.4, 0.22, 0.18, 0.2], right: [2] });
}

export async function drawDeliveryReport(pdf: BrandedPdf, sql: Sql, range: ReportRange) {
  const [counts] = await sql<{ delivered: string; collected: string; failed: string; bookings: string; fees: string }[]>`
    select
      (select count(*) from public.orders where fulfillment_method = 'delivery' and delivered_at >= ${range.start} and delivered_at < ${range.end}) as delivered,
      (select count(*) from public.orders where fulfillment_method <> 'delivery' and collected_at >= ${range.start} and collected_at < ${range.end}) as collected,
      (select count(*) from public.failed_deliveries where created_at >= ${range.start} and created_at < ${range.end}) as failed,
      (select count(*) from public.order_lalamove_bookings where created_at >= ${range.start} and created_at < ${range.end}) as bookings,
      (select coalesce(sum(price_in_centavos), 0) from public.order_lalamove_bookings where created_at >= ${range.start} and created_at < ${range.end}
        and status = 'COMPLETED') as fees`;
  pdf.kpis([
    { label: "Delivered", value: String(n(counts.delivered)) },
    { label: "Picked up", value: String(n(counts.collected)) },
    { label: "Failed deliveries", value: String(n(counts.failed)) },
    { label: "Lalamove bookings", value: String(n(counts.bookings)), note: `${pesos(n(counts.fees))} for completed trips` },
  ]);
  const delivered = await sql<{ id: number; delivered_at: Date; courier: string | null; rider_name: string | null; fee: number | null }[]>`
    select id, delivered_at, courier, rider_name, delivery_fee_in_centavos as fee from public.orders
    where fulfillment_method = 'delivery' and delivered_at >= ${range.start} and delivered_at < ${range.end} order by delivered_at limit ${LIST_LIMIT}`;
  pdf.section("Delivered", "Delivery Orders marked delivered in these dates.");
  if (!delivered.length) pdf.line("No deliveries in these dates.", true);
  else pdf.table(["Order", "Delivered", "Courier", "Rider", "Delivery fee"],
    delivered.map((o) => [`#${o.id}`, when(o.delivered_at), o.courier ? orderLabel(o.courier) : "—", o.rider_name ?? "—", pesos(n(o.fee))]),
    { widths: [0.12, 0.26, 0.2, 0.24, 0.18], right: [4] });
  more(pdf, delivered.length, n(counts.delivered));
  const bookings = await sql<{ order_id: number; created_at: Date; status: string; driver_name: string | null; price: number | null; booked_by_name: string | null }[]>`
    select order_id, created_at, status, driver_name, price_in_centavos as price, booked_by_name from public.order_lalamove_bookings
    where created_at >= ${range.start} and created_at < ${range.end} order by created_at limit ${LIST_LIMIT}`;
  pdf.section("Lalamove bookings", "Bookings made in these dates and how each ended.");
  if (!bookings.length) pdf.line("No Lalamove bookings in these dates.", true);
  else pdf.table(["Order", "Booked", "Status", "Rider", "Booked by", "Fee"],
    bookings.map((b) => [`#${b.order_id}`, when(b.created_at), orderLabel(b.status.toLowerCase().replaceAll("_", "-")), b.driver_name ?? "—", b.booked_by_name ?? "Customer checkout", pesos(n(b.price))]),
    { widths: [0.1, 0.22, 0.16, 0.18, 0.2, 0.14], right: [5] });
  more(pdf, bookings.length, n(counts.bookings));
  const failed = await sql<{ order_id: number; created_at: Date; reason: string; source: string | null; staff_name: string | null }[]>`
    select order_id, created_at, reason, to_jsonb(f)->>'source' as source, staff_name from public.failed_deliveries f
    where created_at >= ${range.start} and created_at < ${range.end} order by created_at limit ${LIST_LIMIT}`;
  pdf.section("Failed deliveries", "Recorded in these dates, by Lalamove or by Staff.");
  if (!failed.length) pdf.line("No failed deliveries in these dates.", true);
  else pdf.table(["Order", "When", "Reason", "Recorded by"],
    failed.map((f) => [`#${f.order_id}`, when(f.created_at), orderLabel(f.reason), f.source === "lalamove" ? "Lalamove" : f.staff_name ?? "—"]),
    { widths: [0.12, 0.26, 0.36, 0.26] });
  more(pdf, failed.length, n(counts.failed));
}

export async function drawRefundRequestsReport(pdf: BrandedPdf, sql: Sql, range: ReportRange) {
  const byStatus = await sql<{ status: ReturnStatus; requests: string; amount: string }[]>`
    select status, count(*) as requests, coalesce(sum(amount_in_centavos), 0) as amount from public.order_returns
    where requested_at >= ${range.start} and requested_at < ${range.end} group by 1 order by 2 desc`;
  const [refunded] = await sql<{ refunds: string; amount: string }[]>`
    select count(*) as refunds, coalesce(sum(coalesce(refund_amount_in_centavos, amount_in_centavos)), 0) as amount from public.order_returns
    where status = 'refunded' and refunded_at >= ${range.start} and refunded_at < ${range.end}`;
  const total = byStatus.reduce((sum, r) => sum + n(r.requests), 0);
  const count = (status: ReturnStatus) => n(byStatus.find((r) => r.status === status)?.requests);
  pdf.kpis([
    { label: "Refund requests", value: String(total) },
    { label: "Refunded in these dates", value: pesos(n(refunded.amount)), note: plural(n(refunded.refunds), "refund") },
    { label: "Rejected", value: String(count("declined")) },
    { label: "Still open", value: String(count("requested") + count("approved") + count("goods received")) },
  ]);
  const byReason = await sql<{ reason: string; requests: string; amount: string }[]>`
    select reason, count(*) as requests, coalesce(sum(amount_in_centavos), 0) as amount from public.order_returns
    where requested_at >= ${range.start} and requested_at < ${range.end} group by 1 order by 2 desc`;
  pdf.pair(
    { title: "By status", head: ["Status", "Requests", "Amount"], rows: byStatus.map((r) => [returnLabel(r.status), String(n(r.requests)), pesos(n(r.amount))]), widths: [0.46, 0.22, 0.32], right: [1, 2] },
    { title: "By reason", head: ["Reason", "Requests", "Amount"], rows: byReason.map((r) => [orderLabel(r.reason), String(n(r.requests)), pesos(n(r.amount))]), widths: [0.46, 0.22, 0.32], right: [1, 2] },
  );
  const list = await sql<{ id: number; order_id: number; requested_at: Date; name: string; reason: string; status: ReturnStatus; amount_in_centavos: number; decline_reason: string | null }[]>`
    select r.id, r.order_id, r.requested_at, ${sql.unsafe(customerNameSql("c"))} as name, r.reason, r.status, r.amount_in_centavos, r.decline_reason
    from public.order_returns r join public.orders o on o.id = r.order_id join public.customers c on c.id = o.customer_id
    where r.requested_at >= ${range.start} and r.requested_at < ${range.end} order by r.requested_at limit ${LIST_LIMIT}`;
  pdf.section("Refund requests", "Every request made in these dates, oldest first.");
  if (!list.length) pdf.line("No refund requests in these dates.", true);
  else pdf.table(["Request", "Order", "Requested", "Customer", "Reason", "Status", "Amount"],
    list.map((r) => [`RMA-${r.id}`, `#${r.order_id}`, when(r.requested_at), r.name, orderLabel(r.reason), returnLabel(r.status), pesos(n(r.amount_in_centavos))]),
    { widths: [0.11, 0.08, 0.19, 0.18, 0.13, 0.15, 0.16], right: [6] });
  more(pdf, list.length, total);
}

export async function drawSupportReport(pdf: BrandedPdf, sql: Sql, range: ReportRange) {
  const byStatus = await sql<{ status: TicketStatus; tickets: string }[]>`
    select status, count(*) as tickets from tickets where created_at >= ${range.start} and created_at < ${range.end} group by 1 order by 2 desc`;
  const [messages] = await sql<{ customer: string; staff: string; assistant: string; conversations: string; resolved: string }[]>`
    select count(*) filter (where m.sender = 'customer') as customer, count(*) filter (where m.sender = 'staff' and not m.internal) as staff,
      count(*) filter (where m.sender = 'assistant') as assistant, count(distinct m.ticket_id) as conversations,
      (select count(*) from tickets where resolved_at >= ${range.start} and resolved_at < ${range.end}) as resolved
    from ticket_messages m where m.created_at >= ${range.start} and m.created_at < ${range.end}`;
  const opened = byStatus.reduce((sum, r) => sum + n(r.tickets), 0);
  pdf.kpis([
    { label: "Tickets opened", value: String(opened) },
    { label: "Resolved in these dates", value: String(n(messages.resolved)) },
    { label: "Conversations active", value: String(n(messages.conversations)), note: "Tickets with a Message in these dates" },
    { label: "Messages", value: String(n(messages.customer) + n(messages.staff) + n(messages.assistant)),
      note: `${n(messages.customer)} Customer · ${n(messages.staff)} Staff · ${n(messages.assistant)} AI` },
  ]);
  const byCategory = await sql<{ category: string | null; tickets: string }[]>`
    select category, count(*) as tickets from tickets where created_at >= ${range.start} and created_at < ${range.end} group by 1 order by 2 desc`;
  pdf.pair(
    { title: "By status", head: ["Status", "Tickets"], rows: byStatus.map((r) => [TICKET_STATUS_LABELS[r.status] ?? orderLabel(r.status), String(n(r.tickets))]), widths: [0.7, 0.3], right: [1] },
    { title: "By category", head: ["Category", "Tickets"], rows: byCategory.map((r) => [r.category ? orderLabel(r.category.replaceAll("_", "-")) : "Not set", String(n(r.tickets))]), widths: [0.7, 0.3], right: [1] },
  );
  const list = await sql<{ id: number; created_at: Date; subject: string; status: TicketStatus; priority: string | null; claimed_by_name: string | null; messages: string }[]>`
    select t.id, t.created_at, t.subject, t.status, t.priority, t.claimed_by_name,
      (select count(*) from ticket_messages m where m.ticket_id = t.id and not m.internal) as messages
    from tickets t where t.created_at >= ${range.start} and t.created_at < ${range.end} order by t.created_at limit ${LIST_LIMIT}`;
  pdf.section("Tickets", "Every Ticket opened in these dates, with its Conversation's Message count.");
  if (!list.length) pdf.line("No Tickets opened in these dates.", true);
  else pdf.table(["Ticket", "Opened", "Subject", "Priority", "Claimed by", "Status", "Messages"],
    list.map((t) => [`TKT-${t.id}`, when(t.created_at), t.subject, t.priority ? orderLabel(t.priority) : "—", t.claimed_by_name ?? "Unclaimed", TICKET_STATUS_LABELS[t.status] ?? orderLabel(t.status), String(n(t.messages))]),
    { widths: [0.1, 0.17, 0.27, 0.1, 0.15, 0.11, 0.1], right: [6] });
  more(pdf, list.length, opened);
}

const APPROVAL_STATUS: Record<string, string> = {
  "waiting-manager": "Waiting", "waiting-ceo": "Waiting", approved: "Approved", completed: "Done", declined: "Declined", cancelled: "Withdrawn",
};

export async function drawApprovalsReport(pdf: BrandedPdf, crms: Sql, range: ReportRange) {
  const list = await crms<{ action: ApprovalAction; target_id: string; amount_in_centavos: string; requester_name: string; status: string;
    manager_name: string | null; ceo_name: string | null; requested_at: Date; reason: string }[]>`
    select action, target_id, amount_in_centavos, requester_name, status, manager_name, ceo_name, requested_at, reason from crms.approval_requests
    where requested_at >= ${range.start} and requested_at < ${range.end} order by requested_at`;
  const status = (s: string) => APPROVAL_STATUS[s] ?? orderLabel(s);
  const count = (label: string) => list.filter((r) => status(r.status) === label).length;
  pdf.kpis([
    { label: "Requests", value: String(list.length) },
    { label: "Approved or done", value: String(count("Approved") + count("Done")) },
    { label: "Declined", value: String(count("Declined")) },
    { label: "Waiting", value: String(count("Waiting")) },
  ]);
  const kinds = new Map<string, number>();
  for (const r of list) kinds.set(ACTION_LABELS[r.action] ?? r.action, (kinds.get(ACTION_LABELS[r.action] ?? r.action) ?? 0) + 1);
  pdf.section("By kind");
  if (kinds.size) pdf.table(["Request", "Count"], [...kinds].sort((a, b) => b[1] - a[1]).map(([k, c]) => [k, String(c)]), { widths: [0.75, 0.25], right: [1] });
  pdf.section("Requests", "Every request made in these dates, oldest first, with who decided it.");
  if (!list.length) { pdf.line("No requests in these dates.", true); return; }
  const target = (r: { action: string; target_id: string }) => r.action.startsWith("order.") ? `#${r.target_id}` : r.action === "product.price" ? `Product ${r.target_id}` : `RMA-${r.target_id}`;
  const rows: Row[] = list.slice(0, LIST_LIMIT).map((r) => [when(r.requested_at), ACTION_LABELS[r.action] ?? r.action, target(r), r.requester_name,
    n(r.amount_in_centavos) ? pesos(n(r.amount_in_centavos)) : "—", status(r.status), r.ceo_name ?? r.manager_name ?? "—"]);
  pdf.table(["Requested", "Request", "For", "Asked by", "Amount", "Status", "Decided by"], rows,
    { widths: [0.17, 0.2, 0.1, 0.14, 0.12, 0.11, 0.16], right: [4] });
  more(pdf, Math.min(list.length, LIST_LIMIT), list.length);
}
