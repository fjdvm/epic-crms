"use server";

import { revalidatePath } from "next/cache";

import { RETURNS_MODULE } from "@/lib/portal/config";
import { canManage, canWork, READ_ONLY_REASON } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { changeReturnLotCodes } from "@/lib/storefront";

import { writeOffInIms, type WriteOffResult } from "./ims-write-off";
import { auditReturnsDenied, auditReturnsDurable } from "./returns-audit";

/**
 * Lot codes on returned items (owner's decision, 2026-12-06). The Customer gives one per item; Staff and Managers may
 * correct it, which is easy to undo, so it is optimistic. Whether it exists in IMS is read on demand. After a Manager
 * refunds a product that cannot come back, an IMS Stock Write-Off opens for its lot; a Manager can retry a refused one.
 */

const LOT_CODE = /^[A-Za-z0-9][A-Za-z0-9 ./#-]{0,59}$/;

export type LotCodeResult = { ok: true; lotCode: string } | { ok: false; reason: string };

export async function changeLotCode(id: number, orderLineId: number, lotCode: string): Promise<LotCodeResult> {
  const staff = await requireModule(RETURNS_MODULE);
  const code = typeof lotCode === "string" ? lotCode.trim().toUpperCase() : "";
  const refuse = async (reason: string): Promise<LotCodeResult> => {
    if (Number.isSafeInteger(id) && id >= 1) await auditReturnsDenied({ type: "return", id }, staff, "return.lot_code_changed", "change the lot code of", reason, { orderLineId });
    return { ok: false, reason };
  };
  if (!canWork(staff)) return refuse(READ_ONLY_REASON);
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(orderLineId) || orderLineId < 1) return refuse("Invalid Return item.");
  if (!LOT_CODE.test(code)) return refuse("Enter the lot code as printed on the label, e.g. UBE-261205-02.");
  const saved = await changeReturnLotCodes(id, [{ orderLineId, lotCode: code }], { id: staff.username, name: staff.name });
  if (!saved.ok) return refuse(saved.reason);
  for (const change of saved.value.changed) {
    await auditReturnsDurable({ type: "return", id }, staff, "return.lot_code_changed",
      `${staff.name} changed the lot code of an item on Return RMA-${id} from ${change.from ?? "none"} to ${change.to}.`,
      { orderLineId: change.orderLineId, from: change.from, to: change.to }, `return:${id}:lot:${change.orderLineId}:${change.to}`);
  }
  revalidatePath(`/refund-requests/${id}`);
  return { ok: true, lotCode: code };
}

/** A Manager retries a write-off IMS refused or could not receive, usually after correcting the lot code. Never moves money. */
export async function retryReturnWriteOff(id: number): Promise<WriteOffResult> {
  const staff = await requireModule(RETURNS_MODULE);
  if (!canManage(staff)) return { ok: false, reason: "Only a Manager can send the write-off to IMS." };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  const result = await writeOffInIms(id, { id: staff.username, name: staff.name }, staff);
  revalidatePath(`/refund-requests/${id}`);
  return result;
}
