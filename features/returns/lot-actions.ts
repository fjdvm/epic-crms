"use server";

import { revalidatePath } from "next/cache";

import { RETURNS_MODULE } from "@/lib/portal/config";
import { canManage } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";

import { writeOffInIms, type WriteOffResult } from "./ims-write-off";
/**
 * Lot codes on returned items (owner's decision, 2026-12-06). Only the Customer enters them; Staff and Managers never
 * change them (owner's decision, 2026-12-08), and a code IMS does not know rejects the Return automatically on the
 * storefront. After a Manager refunds a product that cannot come back, an IMS Stock Write-Off opens for its lot; a
 * Manager can retry a refused one.
 */

/** A Manager retries a write-off IMS refused or could not receive. Never moves money. */
export async function retryReturnWriteOff(id: number): Promise<WriteOffResult> {
  const staff = await requireModule(RETURNS_MODULE);
  if (!canManage(staff)) return { ok: false, reason: "Only a Manager can send the write-off to IMS." };
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Return number." };
  const result = await writeOffInIms(id, { id: staff.username, name: staff.name }, staff);
  revalidatePath(`/refund-requests/${id}`);
  return result;
}
