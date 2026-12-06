"use server";

import { revalidatePath } from "next/cache";

import { FULFILMENT_MODULE } from "@/lib/portal/config";
import { canManage } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { sendOrderLossWriteOff, type LossWriteOffItem } from "@/lib/storefront";

import { auditFulfilmentDenied } from "./fulfilment-audit";
import { auditLossWriteOffs } from "./loss-write-offs";

export type LossWriteOffResult = { ok: true; items: LossWriteOffItem[] } | { ok: false; reason: string };

/** A Manager retries the company-loss write-offs IMS refused or never got. Waits for IMS; never moves money. */
export async function retryLossWriteOff(orderId: number): Promise<LossWriteOffResult> {
  const staff = await requireModule(FULFILMENT_MODULE);
  if (!Number.isSafeInteger(orderId) || orderId < 1) return { ok: false, reason: "Invalid Order number." };
  if (!canManage(staff)) {
    const reason = "Only a Manager can send the write-off to IMS.";
    await auditFulfilmentDenied(orderId, staff, "writeoff.requested", "retry the IMS company-loss Stock Write-Off for", reason);
    return { ok: false, reason };
  }
  const sent = await sendOrderLossWriteOff(orderId, { id: staff.username, name: staff.name });
  if (!sent.ok) {
    await auditFulfilmentDenied(orderId, staff, "writeoff.requested", "retry the IMS company-loss Stock Write-Off for", sent.reason);
    return sent;
  }
  await auditLossWriteOffs(orderId, staff, sent.value);
  revalidatePath(`/orders/${orderId}`);
  return { ok: true, items: sent.value };
}
