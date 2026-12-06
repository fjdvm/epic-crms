/** Server code only: never imported by a client component. */
import { database } from "@/lib/db";
import type { Staff } from "@/lib/portal/client";
import type { LossWriteOffItem } from "@/lib/storefront";

import { auditFulfilment, auditFulfilmentDenied } from "./fulfilment-audit";

/**
 * Company loss in IMS (owner's decision, 2026-12-07): when a cancelled, dispatched Order is refunded and its goods are
 * written off or never come back, the storefront opens one Pending Approval IMS Stock Write-Off per line. The Order page
 * shows each line's state (pending, sent or failed); a Manager retries a failed one. The refund never depends on it.
 */
export type LossWriteOff = LossWriteOffItem & { source: "failed-delivery" | "cancellation-after-dispatch" };

/** This Order's company-loss write-offs; empty when there are none, null when CREOMS cannot read them. */
export async function loadLossWriteOffs(orderId: number): Promise<LossWriteOff[] | null> {
  try {
    const rows = await database()`select order_line_id, product_name, quantity, state, ims_number, error, source
      from public.order_loss_write_offs where order_id = ${orderId} order by line_id`;
    return rows.map((row) => ({
      orderLineId: row.order_line_id === null ? null : Number(row.order_line_id), productName: String(row.product_name),
      quantity: Number(row.quantity), state: row.state, number: row.ims_number ?? null, error: row.error ?? null, source: row.source,
    }));
  } catch {
    return null;
  }
}

/** Records what IMS did with the write-offs: one durable event per write-off number set, or a failure with IMS's reason. */
export async function auditLossWriteOffs(orderId: number, staff: Staff, items: readonly LossWriteOffItem[]) {
  if (!items.length) return;
  const failed = items.find((item) => item.state !== "sent");
  if (failed) {
    await auditFulfilmentDenied(orderId, staff, "writeoff.requested", "open the IMS company-loss Stock Write-Off for", failed.error ?? "IMS did not answer.");
    return;
  }
  const numbers = [...new Set(items.map((item) => item.number).filter(Boolean))].join(", ");
  await auditFulfilment(orderId, staff, "writeoff.requested",
    `${staff.name} sent Order #${orderId}'s written-off goods to IMS as company-loss Stock Write-Off ${numbers}, pending IMS approval.`,
    { numbers, source: "order-cancellation" }, `ims_write_off:${numbers}`, true);
}
