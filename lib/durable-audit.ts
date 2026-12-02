import { recordAudit, type AuditEvent } from "@/lib/audit-trail";
import { crmsDatabase } from "@/lib/crms-db";
import { deliverGatewayAuditEvent, gatewayAuditTrail } from "@/lib/gateway";
import { deliverPendingAudits, savePendingAudit } from "@/lib/pending-audit";

/**
 * For money and Manager decisions (#743, #841): the event is saved as a pending audit record, then delivered with any
 * older pending records, and retried later if the gateway is down. If the record cannot be saved the event falls back to
 * the best-effort path. Never throws, so a saved change is never undone by its audit.
 */
export async function recordDurably(event: AuditEvent): Promise<void> {
  try {
    await savePendingAudit(crmsDatabase(), event);
  } catch (error) {
    console.error("The pending audit record could not be saved", error);
    await recordAudit(gatewayAuditTrail, event);
    return;
  }
  try {
    await deliverPendingAudits(crmsDatabase(), deliverGatewayAuditEvent);
  } catch (error) {
    console.error("Pending audit records could not be delivered", error);
  }
}
