import type postgres from "postgres";

import { stageOf, type Stage } from "@/features/customer-profiles/rules";

import type { Span } from "./period";
import { notReplacement } from "@/lib/replacement-order";

/** One row of the Summary's Customers list; dates are ISO strings so the list survives the figures route. */
export interface DashboardCustomer {
  id: string;
  name: string;
  email: string;
  orders: number;
  lastOrder: string | null;
  since: string;
}

/** The most Customers listed per tab; the counts stay exact and "View all" opens the full list. */
export const LISTED_CUSTOMERS = 100;

export interface CustomersByStage {
  counts: Record<Stage, number>;
  /** Per Stage, the most recent first (last Order, else sign-up), at most LISTED_CUSTOMERS each. */
  customers: Record<Stage, DashboardCustomer[]>;
}

export interface NewCustomerList {
  /** Newest first, at most LISTED_CUSTOMERS. */
  customers: DashboardCustomer[];
}

const iso = (value: Date | string | null) => value === null ? null : new Date(value).toISOString();

/** Verified storefront Customers only. */
export async function customersByStageAt(sql: postgres.Sql, now: Date): Promise<CustomersByStage> {
  const rows = await sql<{ id: string; name: string | null; email: string | null; since: Date; orders: number; last_order: Date | null }[]>`
    select c.id, c.full_name as name, c.email, u."createdAt" as since,
      count(o.id)::int as orders, max(o.created_at) as last_order
    from public.customers c
    join neon_auth."user" u on u.id::text = c.id and u."emailVerified"
    left join public.orders o on o.customer_id = c.id and o.status <> 'cancelled' and ${notReplacement(sql, "o")}
    where to_jsonb(c)->>'deleted_at' is null
    group by c.id, u."createdAt"
    order by coalesce(max(o.created_at), u."createdAt") desc, c.id`;
  const counts: Record<Stage, number> = { new: 0, "first-order": 0, repeat: 0, "at-risk": 0, lost: 0 };
  const customers: Record<Stage, DashboardCustomer[]> = { new: [], "first-order": [], repeat: [], "at-risk": [], lost: [] };
  for (const row of rows) {
    const stage = stageOf({ orders: row.orders, lastOrder: row.last_order }, now);
    counts[stage]++;
    if (customers[stage].length < LISTED_CUSTOMERS) customers[stage].push(listed(row));
  }
  return { counts, customers };
}

function listed(row: { id: string; name: string | null; email: string | null; since: Date; orders: number; last_order: Date | null }): DashboardCustomer {
  return {
    id: row.id, name: row.name?.trim() || row.email || "Unnamed Customer", email: row.email ?? "",
    orders: row.orders, lastOrder: iso(row.last_order), since: iso(row.since)!,
  };
}

/** Customer since is the auth sign-up date, irrespective of when verification happened. */
export async function newCustomersIn(sql: postgres.Sql, span: Span): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count
    from public.customers c
    join neon_auth."user" u on u.id::text = c.id and u."emailVerified"
    where to_jsonb(c)->>'deleted_at' is null and u."createdAt" >= ${span.start} and u."createdAt" < ${span.end}`;
  return row.count;
}

/** The verified Customers who signed up in the period, newest first, with their non-cancelled Orders. */
export async function newCustomerListIn(sql: postgres.Sql, span: Span): Promise<NewCustomerList> {
  const rows = await sql<{ id: string; name: string | null; email: string | null; since: Date; orders: number; last_order: Date | null }[]>`
    select c.id, c.full_name as name, c.email, u."createdAt" as since,
      count(o.id)::int as orders, max(o.created_at) as last_order
    from public.customers c
    join neon_auth."user" u on u.id::text = c.id and u."emailVerified"
    left join public.orders o on o.customer_id = c.id and o.status <> 'cancelled' and ${notReplacement(sql, "o")}
    where to_jsonb(c)->>'deleted_at' is null and u."createdAt" >= ${span.start} and u."createdAt" < ${span.end}
    group by c.id, u."createdAt"
    order by u."createdAt" desc, c.id
    limit ${LISTED_CUSTOMERS}`;
  return { customers: rows.map(listed) };
}

/** Leads remain separate from verified Customers, regardless of the chosen period. */
export async function unverifiedLeads(sql: postgres.Sql): Promise<{ count: number }> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count
    from public.customers c
    join neon_auth."user" u on u.id::text = c.id
    where not u."emailVerified" and to_jsonb(c)->>'deleted_at' is null`;
  return { count: row.count };
}
