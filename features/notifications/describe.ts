import { orderAnchor } from "@/features/customer-profiles/orders";
import { returnAnchor } from "@/features/returns/anchor";

import { escalationReasonLabel } from "@/features/tickets/escalate-reasons";

import type { ConflictDetail, UnusualActivityDetail, DeliveryFailedDetail, DeliveryLateDetail, EscalationDetail, Notification, ReassignDetail, SentBackDetail, SlaMissedDetail } from "./notifications";

/** What a Lalamove booking that ended before pickup means for the team (#920). */
const ENDED_BEFORE_PICKUP: Record<DeliveryFailedDetail["status"], string> = {
  EXPIRED: "Lalamove found no rider for",
  CANCELED: "The Lalamove rider cancelled",
  REJECTED: "Lalamove rejected the booking for",
};

/** What a notification says and where it leads; the bell and the toast read it the same way. */
export function describeNotification(n: Notification): { text: string; href: string } {
  const ticket = `TKT-${n.ticketId}`;
  const href = `/tickets/${n.ticketId}`;

  const stars = `${n.rating} ${n.rating === 1 ? "star" : "stars"}`;

  switch (n.kind) {
    case "new-customer":
      return { text: `${n.customerName} became a Customer`, href: `/customer-profiles/${encodeURIComponent(n.customerId)}` };
    case "ticket-new":
      return { text: `${n.customerName} raised ${ticket}`, href };
    case "ticket-message":
      return { text: `${n.customerName} sent a message on ${ticket}`, href };
    case "feedback-low":
      return { text: `${n.customerName} rated Order #${n.orderId} ${stars}`, href: `/customer-profiles/${encodeURIComponent(n.customerId)}#${orderAnchor(n.orderId!)}` };
    case "order-free-delivery":
      return { text: `${n.customerName} placed Order #${n.orderId} · Free delivery, confirmed. No quote is needed`, href: `/orders/${n.orderId}` };
    case "order-placed":
      return { text: `${n.customerName} placed Order #${n.orderId}`, href: `/orders/${n.orderId}` };
    case "order-delivery-fee":
      return { text: `${n.customerName} placed Order #${n.orderId}, which needs a Delivery fee`, href: `/orders/${n.orderId}` };
    case "order-payment-proof":
      return { text: `${n.customerName} submitted Payment proof for Order #${n.orderId}`, href: `/orders/${n.orderId}` };
    case "order-overdue":
      return { text: `Order #${n.orderId} from ${n.customerName} is Overdue to confirm`, href: `/orders/${n.orderId}` };
    case "payment-review":
      return { text: `Order #${n.orderId} from ${n.customerName} needs a Manager payment review after 3 rejected proofs`, href: `/orders/${n.orderId}` };
    case "payment-review-overdue":
      return { text: `The payment review for Order #${n.orderId} from ${n.customerName} is Overdue. Nothing is cancelled; a Manager must decide`, href: `/orders/${n.orderId}` };
    case "delivery-no-rider":
      return { text: `No rider took Order #${n.orderId}. It is back in To ship: book Lalamove again or use a manual courier.`, href: `/delivery/${n.orderId}` };
    case "delivery-failed": {
      const ended = (n.detail as DeliveryFailedDetail | null | undefined)?.status;
      if (ended && ENDED_BEFORE_PICKUP[ended]) {
        return { text: `${ENDED_BEFORE_PICKUP[ended]} Order #${n.orderId}. It is back in To ship: book Lalamove again or use a manual courier.`, href: `/delivery/${n.orderId}` };
      }
      // Lalamove's failures after pickup are always Recipient unreachable, which opens no cancellation (2026-12-07).
      return { text: `Lalamove could not deliver Order #${n.orderId} to ${n.customerName}. Waiting for the Customer: refund request or Ticket.`, href: `/orders/${n.orderId}/failed-delivery` };
    }
    case "delivery-late":
      return {
        text: (n.detail as DeliveryLateDetail | null | undefined)?.late === "past-eta"
          ? `Order #${n.orderId} for ${n.customerName} is late: the rider is past the estimated arrival.`
          : `Order #${n.orderId} for ${n.customerName} is late: no rider has picked it up yet.`,
        href: `/delivery/${n.orderId}`,
      };
    case "return-requested":
      return { text: `${n.customerName} requested Return RMA-${n.returnId}`, href: `/refund-requests#${returnAnchor(n.returnId!)}` };
    case "ticket-reassigned": {
      const d = n.detail as ReassignDetail | null | undefined;
      if (!d) return { text: `${ticket} was reassigned`, href };
      const what = d.count > 1 ? `${d.count} Tickets` : ticket;
      const where = d.count > 1 ? "/tickets" : href;
      return {
        text: d.side === "new"
          ? `${d.by} moved ${what} from ${d.from} to you. Reason: ${d.reason}`
          : `${d.by} moved ${what} from you to ${d.to}. Reason: ${d.reason}`,
        href: where,
      };
    }
    case "ticket-escalated": {
      const d = n.detail as EscalationDetail | null | undefined;
      if (!d) return { text: `${ticket} was escalated to the Managers`, href };
      return { text: `${d.by} escalated ${ticket}: ${escalationReasonLabel(d.reason)}. ${d.note}`, href };
    }
    case "ticket-sent-back": {
      const d = n.detail as SentBackDetail | null | undefined;
      if (!d) return { text: `${ticket} was sent back to you by a Manager`, href };
      return { text: `${d.by} sent ${ticket} back to you. ${d.note}`, href };
    }
    case "ticket-sla-missed": {
      const target = (n.detail as SlaMissedDetail | null | undefined)?.target === "resolve" ? "resolve" : "first reply";
      return { text: `${ticket} for ${n.customerName} missed its ${target} Service level`, href };
    }
    case "payment-conflict":
      return (n.detail as ConflictDetail | null | undefined)?.reason === "cancelled"
        ? { text: `A Xendit payment for Order #${n.orderId} arrived after it was cancelled. A Manager must refund it`, href: "/transactions?tab=payment" }
        : { text: `A Xendit payment for Order #${n.orderId} does not match the Order. A Manager must refund or settle it`, href: "/transactions?tab=payment" };
    case "refund-failed": {
      const reason = (n.detail as ConflictDetail | null | undefined)?.reason;
      const what = reason === "return" ? "Return refund" : "cancellation refund";
      return { text: `Xendit could not send the ${what} for Order #${n.orderId} to ${n.customerName}. Retry it or record it sent by hand`, href: "/transactions?tab=refund" };
    }
    case "courier-conflict":
      return (n.detail as ConflictDetail | null | undefined)?.reason === "completed"
        ? { text: `Lalamove says Order #${n.orderId} was delivered, but it is not marked delivered`, href: `/delivery/${n.orderId}` }
        : { text: `Lalamove cancelled the booking for Order #${n.orderId}, but it still shows dispatched with no failed delivery`, href: `/delivery/${n.orderId}` };
    case "unusual-activity": {
      const d = n.detail as UnusualActivityDetail | null | undefined;
      return { text: `Unusual activity: ${d?.summary ?? n.customerName}`, href: d?.href ?? "/dashboard" };
    }
    case "ticket-not-fixed":
      return { text: `${n.customerName} says ${ticket} is not fixed`, href };
  }
}
