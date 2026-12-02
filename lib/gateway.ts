import { createHash } from "node:crypto";

import { auditModule } from "@/lib/audit-catalog";
import { recordAudit, type AuditTrail } from "@/lib/audit-trail";
import type { FileStorage } from "@/features/tickets/attachments";
import type { LiveConversationUrl } from "@/features/tickets/live";
import type { SendAppEmail } from "@/features/tickets/ticket-actions";

/** Queues an App email through the api-gateway's notifications service, as the "crms" Caller. */
export const sendAppEmail: SendAppEmail = async (email) => {
  const { base, key } = gateway();

  const response = await fetch(`${base}/notifications/emails/app`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...email, app: "crms" }),
  });

  if (!response.ok) throw new Error(`The gateway refused the email: ${response.status}`);
};

/** Delivers every CREOMS Audit Event through the gateway, with a bounded, best-effort write. */
export const gatewayAuditTrail: AuditTrail = (event) => recordAudit(deliverGatewayAuditEvent, event);

/** Acknowledged delivery for callers with a persisted audit receipt. Failures remain retryable. */
export const deliverGatewayAuditEvent: AuditTrail = async (event) => {
  const { base, key } = gateway();
  const { operationId, module, ...fields } = event;
  const idempotencyKey = createHash("sha256")
    .update(JSON.stringify([event.action, event.target.type, event.target.id, operationId]))
    .digest("hex");
  const response = await fetch(`${base}/audit/events`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...fields, module: auditModule(module), source: "CRMS", idempotency_key: idempotencyKey }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) {
    // Name what was refused, so a missing catalog entry shows in the logs instead of disappearing.
    const reason = (await response.text().catch(() => "")).slice(0, 200);
    throw Object.assign(new Error(`The gateway refused the audit event ${event.action}: ${response.status}${reason ? ` ${reason}` : ""}`), { status: response.status });
  }
};

/** Where the Customer reviews a Ticket in the storefront. */
export function storefrontTicketUrl(id: number): string {
  const base = process.env.CREOMS_STOREFRONT_URL;

  if (!base) throw new Error("CREOMS_STOREFRONT_URL is not set; see .env.example");

  return `${base.replace(/\/$/, "")}/support/${id}`;
}

function gateway(): { base: string; key: string } {
  const base = process.env.CREOMS_GATEWAY_URL;
  const key = process.env.CREOMS_GATEWAY_CALLER_KEY;

  if (!base || !key)
    throw new Error("CREOMS_GATEWAY_URL and CREOMS_GATEWAY_CALLER_KEY must be set; see .env.example");

  return { base: base.replace(/\/$/, ""), key };
}

/**
 * The address a Staff member's browser opens to join a Ticket's Conversation. The Live ticket in it
 * names the Staff member, the Ticket and the Staff role, and expires within about a minute.
 */
export const liveConversationUrl: LiveConversationUrl = async (ticketId, staffId) => {
  const { base, key } = gateway();

  const response = await fetch(`${base}/live-tickets`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ userId: staffId, ticketId: String(ticketId), role: "Staff" }),
  });

  if (!response.ok) throw new Error(`The gateway refused a Live ticket: ${response.status}`);

  const { ticket } = (await response.json()) as { ticket: string };

  return `${base.replace(/^http/, "ws")}/notifications/conversations/${ticketId}/live?ticket=${encodeURIComponent(ticket)}`;
};

/** Calls file-storage through the gateway as the "crms" Caller, which the gateway maps to the CRMS Client System. */
async function storage<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { base, key } = gateway();

  const response = await fetch(`${base}/files${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  });

  if (!response.ok) throw new Error(`file-storage refused ${init.method ?? "GET"} ${path}: ${response.status}`);

  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** Private images default to Permanent; delivery and refund evidence starts Temporary. */
export const gatewayFileStorage: Omit<FileStorage, "upload"> & {
  linkRefundProof(fileId: string, returnId: number): Promise<void>;
  linkOrderRefundProof(fileId: string, orderId: number): Promise<void>;
  promote(fileId: string): Promise<void>;
} = {
  async promote(fileId) {
    const file = await storage<{ id: string; retentionType: string; expiresAt: string | null }>(`/${encodeURIComponent(fileId)}`, {
      method: "PATCH",
      body: JSON.stringify({ retentionType: "permanent" }),
    });
    if (file?.id !== fileId || file.retentionType !== "permanent" || file.expiresAt !== null) {
      throw new Error("file-storage did not confirm Permanent retention");
    }
  },

  async linkOrderRefundProof(fileId, orderId) {
    await storage(`/${encodeURIComponent(fileId)}/links`, { method: "POST",
      body: JSON.stringify({ system: "CRMS", entityType: "order", entityId: String(orderId), role: "cancellation-refund-proof" }) });
  },

  async linkRefundProof(fileId, returnId) {
    await storage(`/${fileId}/links`, {
      method: "POST",
      body: JSON.stringify({ system: "CRMS", entityType: "return", entityId: String(returnId), role: "refund-proof" }),
    });
  },

  async linkToMessage(fileId, messageId) {
    await storage(`/${fileId}/links`, {
      method: "POST",
      body: JSON.stringify({
        system: "CRMS",
        entityType: "ticket-message",
        entityId: String(messageId),
        role: "attachment",
      }),
    });
  },

  async viewUrl(fileId) {
    return (await storage<{ url: string }>(`/${fileId}`)).url;
  },

  async remove(fileId) {
    await storage(`/${fileId}`, { method: "DELETE" });
  },
};
