import { randomUUID } from "node:crypto";
import type postgres from "postgres";

import { approvals } from "@/features/approvals/server";
import { crmsDatabase } from "@/lib/crms-db";
import { database } from "@/lib/db";
import { ORDERS_MODULE } from "@/lib/portal/config";

/** The Approvals action for a Customer's To ship cancel request (owner's decision, 2026-12-06). */
export const CANCEL_REQUEST_ACTION = "order.cancel-request";

/**
 * Puts each Customer's waiting To ship cancel request on Approvals, where only a Manager-level Role decides it, and queues
 * the Managers' notice and email once. A request no longer waiting on the storefront (decided on the Order page, withdrawn
 * by the Customer, or closed by the payment deadline) leaves the queue. Runs on the storefront's signal, a reconnect or a
 * person's action, never on a timer.
 */
export async function syncCancelRequests(reader: postgres.Sql = database(), writer: postgres.Sql = crmsDatabase()) {
  const waiting = await reader`select r.id, r.order_id, r.reason, r.requested_by_id, r.requested_by_name, o.paid_at,
      coalesce(o.total_in_centavos, o.subtotal_in_centavos + coalesce(o.delivery_fee_in_centavos, 0)) as total_in_centavos
    from public.order_cancel_requests r join public.orders o on o.id = r.order_id where r.status = 'waiting'`;
  let created = 0;
  for (const r of waiting) {
    // Only a paid Order is refunded on approval, so only its amount is money moving.
    const amount = r.paid_at ? Number(r.total_in_centavos) : 0;
    const requester = `customer:${r.requested_by_id}`;
    await writer.begin(async tx => {
      const inserted = await tx`insert into crms.approval_requests (id, module, action, target_id, payload, amount_in_centavos, limit_in_centavos, reason, requester_id, requester_name)
        values (${r.id}, ${ORDERS_MODULE}, ${CANCEL_REQUEST_ACTION}, ${String(r.order_id)}, ${tx.json({ requestId: r.id })}, ${amount},
        (select limit_in_centavos from crms.approval_settings where singleton), ${r.reason}, ${requester}, ${r.requested_by_name})
        on conflict do nothing returning id`;
      if (!inserted.length) return;
      created++;
      await tx`insert into crms.approval_events (id, request_id, action, actor_id, actor_name, details)
        values (${randomUUID()}, ${r.id}, 'approval.requested', ${requester}, ${r.requested_by_name}, ${tx.json({ orderId: r.order_id })})`;
      // The storefront already recorded order.cancel_requested under the Customer: one audit event per fact.
      await tx`insert into crms.approval_notices (key, request_id, audience, text)
        values (${`approval:${r.id}:waiting-manager:manager`}, ${r.id}, 'manager',
        ${`${r.requested_by_name} asked to cancel Order #${r.order_id}: ${r.reason}`}) on conflict do nothing`;
    });
  }
  const ids = waiting.map(r => String(r.id));
  await writer`update crms.approval_requests set status = 'completed', completed_at = now()
    where action = ${CANCEL_REQUEST_ACTION} and status = 'waiting-manager' and not (id::text = any(${ids}))`;
  await approvals().deliverNotices();
  return { created, baselined: false };
}
