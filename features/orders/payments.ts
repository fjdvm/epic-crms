import { customerNameSql } from "@/lib/deleted-customer";
import type postgres from "postgres";

import { isPrepaid, PREPAID_METHODS, type PaymentMethod } from "./payment-methods";

export type { PaymentMethod };

/**
 * One prepaid Order paid online, or one Cash on Delivery Order: everything the Payments work tabs count. Manual payment proofs
 * are retired (owner's decision, 2026-11-30, #826): online Orders are paid only through Xendit, so nothing here waits for a check.
 */
export interface PaymentRow {
  id: number;
  customer: { id: string; name: string };
  method: PaymentMethod;
  status: string;
  /** Centavos, including the Delivery fee. */
  total: number;
  createdAt: Date;
  /** When it was paid: by Xendit, or (for Orders from before online payment) by Staff. Null while unpaid and for Cash on Delivery. */
  paid: { at: Date; online: boolean } | null;
}

export type PaymentsResult = { ok: true; rows: PaymentRow[]; now: Date } | { ok: false; reason: string };

/** Days of settled Orders (paid, collected) the page keeps counting. */
export const PAYMENTS_WINDOW_DAYS = 30;

const ACTIVE = ["confirmed", "preparing", "dispatched"];

/** Open Cash on Delivery at any age, plus everything paid or collected in the window. */
export async function paymentRows(sql: postgres.Sql, now: Date = new Date()): Promise<PaymentRow[]> {
  const since = new Date(now.getTime() - PAYMENTS_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const rows = await sql<{
    id: number; customer_id: string; full_name: string; payment_method: PaymentMethod; status: string; total: number;
    paid_by_id: string | null; paid_at: Date | null; created_at: Date;
  }[]>`
    select o.id, o.customer_id, ${sql.unsafe(customerNameSql('c'))} as full_name, o.payment_method, o.status,
      case when o.paid_by_id = 'xendit' then coalesce(o.total_in_centavos, o.subtotal_in_centavos + coalesce(o.delivery_fee_in_centavos, 0))
        else o.subtotal_in_centavos + coalesce(o.delivery_fee_in_centavos, 0) end as total,
      o.paid_by_id, o.paid_at, o.created_at
    from public.orders o join public.customers c on c.id = o.customer_id
    where ((o.payment_method in ${sql(PREPAID_METHODS)} and o.paid_at is not null) or o.payment_method = 'cash-on-delivery')
      and (o.status in ${sql(ACTIVE)} or o.created_at >= ${since})
    order by o.id`;

  return rows.map(o => ({
    id: o.id, customer: { id: o.customer_id, name: o.full_name }, method: o.payment_method, status: o.status, total: o.total, createdAt: o.created_at,
    paid: o.paid_at ? { at: o.paid_at, online: o.paid_by_id === "xendit" } : null,
  }));
}

export type PaymentTab = "cod" | "paid";

const PREPAID_PAID = ["paid", "preparing", "dispatched", "delivered", "received", "ready for pickup", "collected"];
/** Cash on Delivery Orders whose cash is still out with the courier. */
export const COD_OPEN = ["confirmed", "preparing", "dispatched"];

/** Cash on Delivery the courier has not yet handed back as delivered. */
export const codToCollect = (r: PaymentRow): boolean => r.method === "cash-on-delivery" && COD_OPEN.includes(r.status);
/** Money in: a prepaid Order paid, or Cash on Delivery collected on delivery. */
export const settled = (r: PaymentRow): boolean =>
  isPrepaid(r.method) ? r.paid !== null && PREPAID_PAID.includes(r.status) : ["delivered", "received", "collected"].includes(r.status);

/** The work tabs and their counts, all derived from the rows. */
export function summarize(rows: PaymentRow[], now: Date) {
  const tabs: Record<PaymentTab, PaymentRow[]> = {
    cod: rows.filter(codToCollect),
    paid: rows.filter(settled).sort((a, b) => b.id - a.id),
  };
  const sum = (list: PaymentRow[]) => list.reduce((total, r) => total + r.total, 0);
  const collected = rows.filter((r) => r.method === "cash-on-delivery" && settled(r));
  return {
    tabs,
    paid: { count: tabs.paid.length, centavos: sum(tabs.paid) },
    collected: { count: collected.length, centavos: sum(collected) },
    toCollect: { count: tabs.cod.length, centavos: sum(tabs.cod) },
    now,
  };
}
