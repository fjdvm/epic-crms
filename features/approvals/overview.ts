import { database } from "@/lib/db";
import { FULFILMENT_MODULE, ORDERS_MODULE, PAYMENTS_MODULE, RETURNS_MODULE, SENIOR_PWD_MODULE } from "@/lib/portal/config";
import { requireManagement } from "@/lib/portal/staff";
import { crmsDatabase } from "@/lib/crms-db";
import { loadIdReadFlags } from "@/features/senior-pwd/id-reader";
import { listVerifications } from "@/features/senior-pwd/verifications";

import { approvals } from "./server";
import { idCheckToView, toView, type ApprovalView } from "./view";

/** The Modules whose requests land on the Approvals page. */
export const APPROVAL_MODULES = [RETURNS_MODULE, PAYMENTS_MODULE, FULFILMENT_MODULE, ORDERS_MODULE, SENIOR_PWD_MODULE] as const;

/**
 * Everything waiting on Approvals, newest first: the requests raised under every Module and the Senior/PWD ID checks.
 * Approvals is part of Management, so only a Manager-level Role (Admin included) holding it opens the page, and they
 * see every type. One type being unreadable never hides the others.
 */
export async function loadApprovalRows(): Promise<{ staff: Awaited<ReturnType<typeof requireManagement>>; rows: ApprovalView[]; unavailable: string[] }> {
  const staff = await requireManagement();
  const unavailable: string[] = [];
  const rows: ApprovalView[] = [];

  await Promise.all(APPROVAL_MODULES.map(async (module) => {
    try {
      if (module === SENIOR_PWD_MODULE) {
        const { pending, decided } = await listVerifications(database(), new Date());
        // The ID reader's flags are extra help; the list still shows without them.
        const flags = await loadIdReadFlags(crmsDatabase(), pending.map((v) => v.id)).catch(() => new Map<number, string[]>());
        rows.push(...[...pending, ...decided].map((v) => idCheckToView(v, flags.get(v.id)?.length)));
        return;
      }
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
