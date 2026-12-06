/** Server code only: never imported by a client component, and not a Server Action (it takes the acting Staff member). */
import type { Staff } from "@/lib/portal/client";
import { sendReturnWriteOff, type ReturnWriteOffItem } from "@/lib/storefront";

import { auditReturnsDenied, auditReturnsDurable } from "./returns-audit";

export type WriteOffResult = { ok: true; items: ReturnWriteOffItem[] } | { ok: false; reason: string };

/** Opens the IMS Stock Write-Off for a refunded Return's items and records the outcome. Called after the refund starts, and by Retry. */
export async function writeOffInIms(id: number, approvedBy: { id: string; name: string }, staff: Staff): Promise<WriteOffResult> {
  const sent = await sendReturnWriteOff(id, approvedBy);
  const items = sent.ok ? sent.value : [];
  const failed = sent.ok ? items.find(item => item.state === "failed") : undefined;
  if (!sent.ok || failed) {
    const reason = sent.ok ? failed!.error ?? "IMS refused the write-off." : sent.reason;
    await auditReturnsDenied({ type: "return", id }, staff, "writeoff.requested", "open the IMS Stock Write-Off for", reason);
    return sent.ok ? { ok: true, items } : sent;
  }
  const numbers = [...new Set(items.map(item => item.number).filter(Boolean))].join(", ");
  await auditReturnsDurable({ type: "return", id }, staff, "writeoff.requested",
    `${approvedBy.name} sent Return RMA-${id}'s items to IMS as Stock Write-Off ${numbers}, pending IMS approval.`,
    { numbers, source: "return", approvedBy: approvedBy.name }, `return:${id}:ims_write_off:${numbers}`);
  return { ok: true, items };
}

