import { escalationReasonLabel } from "@/features/tickets/escalate-reasons";

import type { ApprovalAction } from "./workflow";

/** An escalated Ticket sits in the same list, but a Manager takes it or sends it back on the Ticket itself. */
export type ApprovalListAction = ApprovalAction | "escalation";

/** A request as the browser sees it: plain strings, no Dates. */
export type ApprovalView = {
  id: string;
  action: ApprovalListAction;
  /** The Module the request was raised under; a Return unless said otherwise. */
  module?: string;
  targetId: string;
  amountInCentavos: number;
  limitInCentavos: number;
  reason: string;
  requesterId: string;
  requesterName: string;
  status: string;
  requestedAt: string;
  managerName: string | null;
  ceoName: string | null;
  declineReason: string | null;
  /** What Staff checked when they asked a Manager to decide a Return; only on `return.decide`. */
  check?: { inWindow: boolean; photoSupportsReason: boolean; batchCodeMatches?: boolean; expiryMatches?: boolean; cause?: "product-fault" | "courier-damage" };
};

export type ApprovalTab = "waiting" | "approved" | "declined" | "all";

export const WAITING = ["waiting-manager", "waiting-ceo", "waiting-escalation"];
export const APPROVED = ["approved", "executing", "completed"];

export function inTab(status: string, tab: ApprovalTab): boolean {
  if (tab === "all") return true;
  if (tab === "waiting") return WAITING.includes(status);
  if (tab === "approved") return APPROVED.includes(status);
  return status === "declined";
}

/** What kind of approval a request is, so the list can be grouped and filtered by it. */
export type ApprovalKind = "escalation" | "refund" | "cancellation" | "write-off" | "return" | "price";
export type KindFilter = "all" | ApprovalKind;

export const KIND_LABELS: Record<ApprovalKind, string> = {
  escalation: "Escalations", refund: "Refunds", cancellation: "Cancellations", "write-off": "Write-offs", return: "Returns", price: "Shop prices",
};
export const KINDS = Object.keys(KIND_LABELS) as ApprovalKind[];

export function kindOf(action: ApprovalListAction): ApprovalKind {
  if (action === "escalation") return "escalation";
  if (action === "return.refund") return "refund";
  if (action === "order.cancel-paid" || action === "order.cancel-unpaid" || action === "order.reject" || action === "order.cancel-request" || action === "order.cancel-after-dispatch" || action === "order.cancel-settle") return "cancellation";
  if (action === "write-off") return "write-off";
  if (action === "product.price") return "price";
  return "return";
}

export function isKindFilter(value: string | undefined): value is KindFilter {
  return value === "all" || KINDS.includes(value as ApprovalKind);
}

/** What the request is about and where to open it: a Return, an Order or a Ticket. */
export function targetOf(r: Pick<ApprovalView, "action" | "targetId" | "module">): { label: string; href: string } {
  if (r.action === "escalation") return { label: `TKT-${r.targetId}`, href: `/tickets/${r.targetId}` };
  if (r.action === "product.price") return { label: `Product ${r.targetId}`, href: "/orders/stock" };
  const aboutOrder = r.action.startsWith("order.") || r.action.startsWith("payment.") || (r.action === "write-off" && r.module === "Fulfilment");
  return aboutOrder
    ? { label: `BR-${r.targetId}`, href: `/orders/${r.targetId}` }
    : { label: `RMA-${r.targetId}`, href: `/refund-requests/${r.targetId}` };
}

/** True when the search text is in the request's target (TKT-…, BR-…, RMA-…), its type, who asked or why. */
export function matchesApprovalSearch(r: ApprovalView, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [targetOf(r).label, `#${r.targetId}`, actionLabel(r.action), r.requesterName, r.reason]
    .some((text) => (text ?? "").toLocaleLowerCase().includes(needle));
}

export function actionLabel(action: ApprovalListAction): string {
  return action === "escalation" ? "Escalated ticket" : ACTION_LABELS[action];
}

export const ACTION_LABELS: Record<ApprovalAction, string> = {
  "order.cancel-paid": "Cancel and refund paid order",
  "order.cancel-unpaid": "Cancel order",
  "order.reject": "Reject order",
  "order.cancel-request": "Customer asked to cancel",
  "order.cancel-after-dispatch": "Cancel after dispatch",
  "order.cancel-settle": "Cancellation refund and stock",
  "return.approve": "Approve return",
  "return.decline": "Reject return",
  "return.refund": "Refund",
  "return.replace": "Replacement",
  "return.extend-window": "Extend return window",
  "return.change-destination": "Change refund destination",
  "return.decide": "Decide return",
  "return.reopen": "Review Lot check rejection",
  "write-off": "Write-off",
  "product.price": "Shop price",
};

/** Refunds and write-offs move money or stock, so their approval waits for the server. */
export function isMoneyDecision(action: ApprovalListAction): boolean {
  return action === "order.cancel-paid" || action === "order.cancel-unpaid" || action === "order.reject" || action === "order.cancel-request" || action === "return.refund" || action === "write-off" || action === "product.price" || action === "order.cancel-after-dispatch" || action === "order.cancel-settle";
}

export const pesos = (centavos: number) =>
  new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: centavos % 100 === 0 ? 0 : 2 }).format(centavos / 100);

export function waitingLabel(status: string): string {
  if (status === "waiting-escalation") return "Waiting for a Manager";
  return status === "waiting-ceo" ? "Waiting for final approval" : "Waiting for approval";
}

export function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}

export function summarize(requests: ApprovalView[], now: number) {
  const waiting = requests.filter(r => WAITING.includes(r.status));
  const oldest = waiting.reduce<number | null>((min, r) => Math.min(min ?? Infinity, Date.parse(r.requestedAt)), null);
  const day = new Date(now).toDateString();
  const today = requests.filter(r => new Date(r.requestedAt).toDateString() === day);
  return {
    waiting: waiting.length,
    oldest: oldest === null ? null : ago(new Date(oldest).toISOString(), now),
    money: waiting.reduce((sum, r) => sum + r.amountInCentavos, 0),
    approvedToday: today.filter(r => APPROVED.includes(r.status)).length,
    declinedToday: today.filter(r => r.status === "declined").length,
  };
}

/** Which step, if any, this Role may decide on this request. */
export function stepFor(role: string | null, status: string): "manager" | null {
  // A request left waiting for the old CEO step is finished by any Manager-level person.
  if (role === "manager" && (status === "waiting-manager" || status === "waiting-ceo")) return "manager";
  return null;
}

export function toView(row: Record<string, unknown>): ApprovalView {
  return {
    id: String(row.id), action: row.action as ApprovalAction, module: row.module ? String(row.module) : undefined, targetId: String(row.target_id),
    amountInCentavos: Number(row.amount_in_centavos), limitInCentavos: Number(row.limit_in_centavos),
    reason: String(row.reason ?? ""), requesterId: String(row.requester_id), requesterName: String(row.requester_name),
    status: String(row.status), requestedAt: new Date(row.requested_at as string | Date).toISOString(),
    managerName: (row.manager_name as string | null) ?? null, ceoName: (row.ceo_name as string | null) ?? null,
    declineReason: (row.decline_reason as string | null) ?? null,
    ...(row.action === "return.decide" ? { check: checkOf(row.payload) } : {}),
  };
}

function checkOf(payload: unknown): ApprovalView["check"] {
  const p = (payload ?? {}) as Record<string, unknown>;
  return {
    inWindow: p.inWindow === true, photoSupportsReason: p.photoSupportsReason === true,
    ...(typeof p.batchCodeMatches === "boolean" ? { batchCodeMatches: p.batchCodeMatches } : {}),
    ...(typeof p.expiryMatches === "boolean" ? { expiryMatches: p.expiryMatches } : {}),
    ...(p.cause === "product-fault" || p.cause === "courier-damage" ? { cause: p.cause } : {}),
  };
}

/** Priority: waiting before decided, then the most money at stake, then the oldest request. */
export function byPriority(a: ApprovalView, b: ApprovalView): number {
  const waiting = (r: ApprovalView) => (WAITING.includes(r.status) ? 0 : 1);
  return waiting(a) - waiting(b) || b.amountInCentavos - a.amountInCentavos || Date.parse(a.requestedAt) - Date.parse(b.requestedAt);
}

export const APPROVAL_SORT_OPTIONS = [
  { key: "priority", label: "Priority" },
  { key: "requested", label: "Requested", kind: "date" },
  { key: "amount", label: "Amount", kind: "number" },
] as const;

/** The requests in the Sort menu's order. Ascending Priority is the most urgent first. */
export function sortApprovals(rows: readonly ApprovalView[], sort: { key: string; dir: "asc" | "desc" }): ApprovalView[] {
  const compare =
    sort.key === "amount" ? (a: ApprovalView, b: ApprovalView) => a.amountInCentavos - b.amountInCentavos
      : sort.key === "requested" ? (a: ApprovalView, b: ApprovalView) => Date.parse(a.requestedAt) - Date.parse(b.requestedAt)
        : byPriority;
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => sign * compare(a, b));
}

/** An escalated Ticket as a row of the list: waiting until a Manager takes it (approved) or sends it back (declined). */
export function escalationToView(e: {
  id: number; ticketId: number; reason: string; note: string; escalatedByName: string; at: Date;
  resolution: "taken" | "sent_back" | null; resolutionNote: string | null; resolvedByName: string | null;
}): ApprovalView {
  const status = e.resolution === "taken" ? "approved" : e.resolution === "sent_back" ? "declined" : "waiting-escalation";

  return {
    id: `esc-${e.id}`, action: "escalation", module: "Tickets", targetId: String(e.ticketId), amountInCentavos: 0, limitInCentavos: 0,
    reason: `${escalationReasonLabel(e.reason)}: ${e.note}`, requesterId: "", requesterName: e.escalatedByName, status,
    requestedAt: e.at.toISOString(), managerName: e.resolvedByName, ceoName: null,
    declineReason: status === "declined" ? `Sent back${e.resolvedByName ? ` by ${e.resolvedByName}` : ""}${e.resolutionNote ? `: ${e.resolutionNote}` : ""}` : null,
  };
}
