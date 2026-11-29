import { tool, type ToolSet } from "ai";
import { z } from "zod";

import { listCustomers, type CustomerRow } from "@/features/customer-profiles/customers";
import { getCustomerOrders, type CustomerOrder } from "@/features/customer-profiles/orders";
import { averageOrderIn, ordersIn, returningBuyersIn, salesIn } from "@/features/dashboard/figures";
import { loadOrder, type OrderDetail } from "@/features/orders/orders";
import { maskText } from "@/features/tickets/ai-text";
import { loadTargetHistory } from "@/features/tickets/service-level-store";
import {
  CUSTOMER_PROFILES_MODULE, ORDER_DETAIL_MODULES, ORDERS_MODULE, PRODUCTS_STOCKS_MODULE, TICKETS_MODULE,
} from "@/lib/portal/config";

import { periodSpan, productFactsIn, slaFactsAt, stockFactsAt, type Sources } from "../facts";
import type { ProductFigures, StockFigures } from "../insights";

const DAY = 24 * 60 * 60 * 1000;
const LIST_MAX = 10;
const LAPSED_MAX = 20;
const NOTE_MAX = 1000;

export interface PeriodFigures { salesPesos: number; orders: number; averageOrderPesos: number; returningShare: number | null; buyers: number }
export interface TicketFigures { open: number; atRisk: number; breaching: number; ticketIds: number[] }

/** Everything the look-ups read. Read-only; the database version is `databaseData`, tests pass fakes. */
export interface AdvisorData {
  findCustomers(query: string): Promise<CustomerRow[]>;
  lapsedCustomers(): Promise<CustomerRow[]>;
  customerOrders(customerId: string): Promise<CustomerOrder[]>;
  order(orderId: number): Promise<OrderDetail | null>;
  /** The last 30 whole days and the 30 before, per product. */
  products(): Promise<ProductFigures[]>;
  stock(): Promise<StockFigures[]>;
  figures(days: number): Promise<PeriodFigures>;
  tickets(): Promise<TicketFigures | null>;
}

/** Which Modules unlock each look-up: holding any one of them is enough. */
export const ADVISOR_TOOL_MODULES: Record<string, readonly string[]> = {
  productDetail: [ORDERS_MODULE, PRODUCTS_STOCKS_MODULE],
  periodFigures: [ORDERS_MODULE],
  findCustomers: [CUSTOMER_PROFILES_MODULE],
  customerHistory: [CUSTOMER_PROFILES_MODULE],
  lapsedCustomers: [CUSTOMER_PROFILES_MODULE],
  orderDetail: ORDER_DETAIL_MODULES,
  ticketTrends: [TICKETS_MODULE],
};

const scrub = maskText();
const peso = (centavos: number) => Math.round(centavos) / 100;
const day = (at: Date | null) => (at ? at.toISOString() : null);

/** A customer as the model sees them: name and buying history, never email, phone or address. */
const customer = (c: CustomerRow) => ({
  id: c.id, name: c.name, stage: c.stage, orders: c.orders, totalSpentPesos: peso(c.totalSpent), lastOrder: day(c.lastOrder),
  link: `/customer-profiles/${encodeURIComponent(c.id)}`,
});
/** An Order without its address, payment reference or screenshot. */
const orderSummary = (o: CustomerOrder) => ({
  number: o.id, placed: day(o.createdAt), status: o.status, fulfilment: o.fulfillmentMethod, payment: o.paymentMethod,
  totalPesos: peso(o.total), deliveryFeePesos: o.deliveryFee === null ? null : peso(o.deliveryFee),
  items: o.lines.map((l) => `${l.quantity} × ${l.product}${l.size ? ` ${l.size}` : ""}`),
  feedback: o.feedback ? { rating: o.feedback.rating, comment: o.feedback.comment ? scrub(o.feedback.comment).slice(0, NOTE_MAX) : null } : null,
  link: `/orders/${o.id}`,
});

const soft = async <T>(read: () => Promise<T>): Promise<T | { unavailable: true }> => {
  try { return await read(); } catch { return { unavailable: true }; }
};

/** The read-only look-ups for this person: only those their Modules unlock. Each call is pushed into `used` for the log. */
export function advisorTools(data: AdvisorData, modules: readonly string[], used: { name: string; input: unknown }[]): ToolSet {
  const all = {
    productDetail: tool({
      description: "Sales over the last 30 days (and the 30 before) and current stock for products whose name contains the text.",
      inputSchema: z.object({ name: z.string().min(1).max(100) }),
      execute: async (input) => soft(async () => {
        const needle = input.name.trim().toLowerCase();
        const products = (await data.products()).filter((p) => p.scope === "all" && p.product.toLowerCase().includes(needle));
        const stock = (await data.stock().catch(() => [])).filter((s) => s.name.toLowerCase().includes(needle));
        if (!products.length && !stock.length) return { found: false };
        return {
          found: true,
          products: products.slice(0, LIST_MAX).map((p) => ({
            product: p.product, size: p.size,
            last30Days: { units: p.units, previousUnits: p.previousUnits, salesPesos: peso(p.value), orders: p.orders, previousOrders: p.previousOrders,
              averageRating: p.ratings ? Math.round((p.ratingTotal / p.ratings) * 10) / 10 : null, ratings: p.ratings },
          })),
          stock: stock.map((s) => ({ name: s.name, available: s.available, soldPerDay: s.soldPerDay, daysLeft: s.daysLeft })),
          link: "/orders/stock",
        };
      }),
    }),
    periodFigures: tool({
      description: "Shop-wide sales, orders, average order and returning buyers for the last N whole days (1 to 90).",
      inputSchema: z.object({ days: z.number().int().min(1).max(90) }),
      execute: async (input) => soft(async () => ({ days: input.days, ...(await data.figures(input.days)) })),
    }),
    findCustomers: tool({
      description: "Find customers by name. Returns name, stage, orders, total spent, last order and a profile link.",
      inputSchema: z.object({ query: z.string().min(2).max(80) }),
      execute: async (input) => soft(async () => ({ customers: (await data.findCustomers(input.query)).slice(0, LIST_MAX).map(customer) })),
    }),
    customerHistory: tool({
      description: "One customer's last 10 orders with items, status and any rating. Use an id from findCustomers.",
      inputSchema: z.object({ id: z.string().min(1).max(100) }),
      execute: async (input) => soft(async () => ({ orders: (await data.customerOrders(input.id)).slice(0, LIST_MAX).map(orderSummary) })),
    }),
    lapsedCustomers: tool({
      description: "Customers who stopped buying (stage at-risk or lost), biggest spenders first. For win-back ideas.",
      inputSchema: z.object({}),
      execute: async () => soft(async () => ({ customers: (await data.lapsedCustomers()).slice(0, LAPSED_MAX).map(customer) })),
    }),
    orderDetail: tool({
      description: "One order by its number: status, who paid and packed it and when, items, totals and rating.",
      inputSchema: z.object({ orderNumber: z.string().min(1).max(20) }),
      execute: async (input) => soft(async () => {
        const id = Number(input.orderNumber.replace(/^#/, "").trim());
        if (!Number.isSafeInteger(id) || id <= 0) return { found: false };
        const o = await data.order(id);
        if (!o) return { found: false };
        return {
          found: true, ...orderSummary(o), customer: o.customer.deleted ? "Deleted customer" : o.customer.name,
          paymentStatus: o.paymentLabel, paidAt: day(o.paidBy?.at ?? null), packedAt: day(o.packedBy?.at ?? null),
          proofSubmittedAt: day(o.paymentProof?.submittedAt ?? null), proofRejections: o.proofRejections,
        };
      }),
    }),
    ticketTrends: tool({
      description: "Open tickets now, and how many are close to or past the first-reply target, with links.",
      inputSchema: z.object({}),
      execute: async () => soft(async () => {
        const t = await data.tickets();
        if (!t) return { unavailable: true };
        return { ...t, links: t.ticketIds.slice(0, LIST_MAX).map((id) => `/tickets/${id}`), ticketIds: undefined };
      }),
    }),
  } satisfies ToolSet;

  const given: ToolSet = {};
  for (const [name, t] of Object.entries(all)) {
    if (!ADVISOR_TOOL_MODULES[name].some((m) => modules.includes(m))) continue;
    const execute = t.execute as (input: unknown, options: unknown) => Promise<unknown>;
    given[name] = { ...t, execute: (input: unknown, options: unknown) => { used.push({ name, input }); return execute(input, options); } } as ToolSet[string];
  }
  return given;
}

/** The look-ups against the shop's databases. */
export function databaseData({ source, crms }: Sources, now = new Date()): AdvisorData {
  const span = (days: number) => {
    const end = periodSpan(7, now).end;
    return { start: new Date(end.getTime() - days * DAY), end };
  };
  return {
    findCustomers: async (query) => (await listCustomers(source, { search: query, searchNameOnly: true, pageSize: LIST_MAX, sort: "totalSpent", now })).rows,
    lapsedCustomers: async () => {
      const [atRisk, lost] = await Promise.all((["at-risk", "lost"] as const).map((stage) =>
        listCustomers(source, { stage, pageSize: LAPSED_MAX, sort: "totalSpent", direction: "desc", now })));
      return [...atRisk.rows, ...lost.rows].sort((a, b) => b.totalSpent - a.totalSpent);
    },
    customerOrders: (id) => getCustomerOrders(source, id),
    order: async (id) => {
      const result = await loadOrder(() => source, id);
      if (!result.ok) throw new Error("unavailable");
      return result.order;
    },
    products: () => productFactsIn(source, periodSpan(30, now)),
    stock: () => stockFactsAt({ source, crms }, now),
    figures: async (days) => {
      const s = span(days);
      const [sales, orders, averageOrder, buyers] = await Promise.all([salesIn(source, s), ordersIn(source, s), averageOrderIn(source, s), returningBuyersIn(source, s)]);
      return { salesPesos: peso(sales), orders: orders.counted, averageOrderPesos: peso(averageOrder), returningShare: buyers.share, buyers: buyers.buyers };
    },
    tickets: async () => {
      const sla = await slaFactsAt(source, await loadTargetHistory(crms), now);
      return { open: sla.open, atRisk: sla.atRisk, breaching: sla.breaching, ticketIds: sla.ticketIds };
    },
  };
}

