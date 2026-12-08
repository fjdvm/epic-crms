import type postgres from "postgres";

import { listStorefrontRefunds, type StorefrontRefund } from "@/lib/storefront";

/**
 * The Balance card between syncs (owner's request, 2026-12-08): the money the shop's own records show moving through
 * Xendit since the last "Sync with Xendit" (or ever, before the first one): online payments paid in, less refunds
 * Xendit sent out. Added to the synced balance, it keeps the card current without calling Xendit; a sync replaces it
 * with Xendit's own figure. It knows nothing of Xendit's fees, top-ups or payouts made outside CREOMS.
 */

/** Centavos paid online (Xendit's webhook, recorded by the storefront) since `since`, or ever. */
export async function sumPaidInvoices(sql: postgres.Sql, since: Date | null): Promise<number> {
  const [{ present }] = await sql<{ present: boolean }[]>`select to_regclass(${"public.order_xendit_invoices"}) is not null as present`;
  if (!present) return 0;
  const [{ total }] = await sql<{ total: string }[]>`
    select coalesce(sum(coalesce(paid_amount_in_centavos, amount_in_centavos)), 0)::text as total
    from public.order_xendit_invoices
    where status in ('PAID', 'SETTLED') and paid_at is not null
      ${since ? sql`and paid_at >= ${since}` : sql``}`;
  return Number(total);
}

/** Centavos Xendit refunded or paid out for the shop's refunds, settled since `since`. Hand refunds never touch Xendit. */
export function refundedThroughXendit(refunds: readonly Pick<StorefrontRefund, "rail" | "status" | "amountInCentavos" | "settledAt" | "createdAt">[], since: Date | null): number {
  return refunds
    .filter((r) => r.rail !== "manual" && r.status === "succeeded")
    .filter((r) => !since || new Date(r.settledAt ?? r.createdAt) >= since)
    .reduce((sum, r) => sum + r.amountInCentavos, 0);
}

/** Paid in less refunded out since the last sync (or ever); throws when the refunds could not be read. */
export async function loadShopMovement(sql: postgres.Sql, since: Date | null): Promise<number> {
  const [paid, refunds] = await Promise.all([sumPaidInvoices(sql, since), listStorefrontRefunds()]);
  if (refunds === null) throw new Error("The storefront refunds could not be read");
  return paid - refundedThroughXendit(refunds, since);
}
