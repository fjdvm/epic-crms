import { FULFILMENT_MODULE, ORDERS_MODULE, PAYMENTS_MODULE, RETURNS_MODULE } from "@/lib/portal/config";
import { requireManagement } from "@/lib/portal/staff";

import { approvals } from "./server";
import { toView, type ApprovalView } from "./view";

/** The Modules whose requests land on the Approvals page. */
export const APPROVAL_MODULES = [RETURNS_MODULE, PAYMENTS_MODULE, FULFILMENT_MODULE, ORDERS_MODULE] as const;

/**
 * Everything waiting on Approvals, newest first: the requests raised under every Module.
 * Approvals is part of Management, so only a Manager-level Role (Admin included) holding it opens the page, and they
 * see every type. One type being unreadable never hides the others.
 */
export async function loadApprovalRows(): Promise<{ staff: Awaited<ReturnType<typeof requireManagement>>; rows: ApprovalView[]; unavailable: string[] }> {
  const staff = await requireManagement();
  const unavailable: string[] = [];
  const rows: ApprovalView[] = [];

  await Promise.all(APPROVAL_MODULES.map(async (module) => {
    try {
      if (module === FULFILMENT_MODULE) {
        const { syncCancellationRequests } = await import("@/features/orders/cancellation-sync");
        await syncCancellationRequests();
      }
      const found = await approvals().list(staff, module);
      rows.push(...found.map((row) => toView(row as unknown as Record<string, unknown>)));
    } catch (error) {
      console.error(`Approvals could not read ${module}`, error);
      unavailable.push(module);
    }
  }));

  rows.sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));

  return { staff, rows, unavailable };
}
