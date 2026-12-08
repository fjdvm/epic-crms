"use server";

import { ORDERS_MODULE } from "@/lib/portal/config";
import { canWork, READ_ONLY_REASON } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { ticketsDatabase } from "@/lib/tickets-db";

import { loadCodFlags } from "./cod-actions";
import type { CodFlagLine } from "./cod-confirm";
import { awaitsConfirmation } from "./order-phase";
import { loadOrder, type OrderDetail } from "./orders";
import { matchingPaymentAccounts } from "./payment-account-options";

export type OrderToConfirm = { ok: true; order: OrderDetail; codFlags: CodFlagLine[] } | { ok: false; reason: string };

/**
 * What the Orders board's Confirm order needs to open the same dialog the Order page has: the Order, its Payment
 * accounts and its Cash on Delivery flags. Read-only; confirming itself is `quoteDeliveryFee`, which checks again.
 */
export async function loadOrderToConfirm(id: number): Promise<OrderToConfirm> {
  const staff = await requireModule(ORDERS_MODULE);
  if (!canWork(staff)) return { ok: false, reason: READ_ONLY_REASON };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Order number." };
  const result = await loadOrder(ticketsDatabase, id);
  if (!result.ok) return { ok: false, reason: "CREOMS could not read this Order. Try again in a moment." };
  const order = result.order;
  if (!order) return { ok: false, reason: "This Order no longer exists." };
  if (!awaitsConfirmation(order) || order.deliveryFee !== null) {
    return { ok: false, reason: "This Order was already confirmed or changed. The board is catching up." };
  }
  const [paymentAccounts, flags] = await Promise.all([matchingPaymentAccounts(order.paymentMethod), loadCodFlags(order.id)]);
  return { ok: true, order: { ...order, paymentAccounts }, codFlags: flags.ok ? flags.flags[order.id] ?? [] : [] };
}
