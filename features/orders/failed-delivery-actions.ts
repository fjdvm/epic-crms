"use server";

import { revalidatePath } from "next/cache";
import { database } from "@/lib/db";
import { requireModule } from "@/lib/portal/staff";
import { FULFILMENT_MODULE, ORDERS_MODULE } from "@/lib/portal/config";
import { canWork, READ_ONLY_REASON, shopRole } from "@/lib/portal/roles";
import {
  bookStorefrontLalamove, changeFailedDelivery as changeStorefrontFailedDelivery, readRedeliveryFee, sendStorefrontRedeliveryFee,
  type FailedDeliveryUpdate, type FailedDeliveryResult, type RedeliveryFee, type RedeliveryFeeResult,
} from "@/lib/storefront";
import { recordAudit, staffAuditActor } from "@/lib/audit-trail";
import { gatewayAuditTrail } from "@/lib/gateway";
import { ticketsDatabase } from "@/lib/tickets-db";
import { failedTicketSubject } from "@/features/notifications/failed-delivery-events";
import { approvals } from "@/features/approvals/server";
import { auditFulfilment, auditFulfilmentDenied } from "./fulfilment-audit";
import type { ApprovalOptions, ApprovalResult } from "@/features/approvals/workflow";

const FAILED_DELIVERY_DONE = { record: "recorded a failed delivery on", rebook: "rebooked a failed delivery on", restock: "restocked the goods of a failed delivery on", "write-off": "wrote off the goods of a failed delivery on" } as const;

/** All failed-delivery decisions cross the same authenticated Staff action boundary. */
const FAILED_DELIVERY_EVENTS = { record: "failed_delivery.recorded", rebook: "failed_delivery.rebooked", restock: "failed_delivery.restocked", "write-off": "failed_delivery.written_off" } as const;
const FAILED_DELIVERY_WORDS = { record: "record a failed delivery on", rebook: "rebook a failed delivery on", restock: "restock a failed delivery on", "write-off": "write off a failed delivery on" } as const;

/** All failed-delivery decisions cross the same authenticated Staff action boundary. Each saved change or refusal is an Audit Event (#746). */
export async function changeFailedDelivery(id: number, update: FailedDeliveryUpdate, options: ApprovalOptions = {}): Promise<FailedDeliveryResult | ApprovalResult> {
  const staff = await requireModule(FULFILMENT_MODULE);
  const kind = update && update.action in FAILED_DELIVERY_EVENTS ? update.action : null;
  const attemptId = update && typeof update.attemptId === "string" && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(update.attemptId) ? update.attemptId : null;
  const refused = async <T extends { ok: false; reason: string }>(refusal: T): Promise<T> => {
    // A request waiting for a Manager is the approval workflow's own event, not a refusal.
    if (Number.isSafeInteger(id) && id >= 1 && !(refusal as ApprovalResult).approvalId) {
      await auditFulfilmentDenied(id, staff, kind ? FAILED_DELIVERY_EVENTS[kind] : "failed_delivery.recorded", kind ? FAILED_DELIVERY_WORDS[kind] : "change a failed delivery on",
        refusal.reason, attemptId ? { attempt_id: attemptId } : {});
    }
    return refusal;
  };
  if (!canWork(staff)) return refused({ ok: false, reason: READ_ONLY_REASON });
  if (!Number.isSafeInteger(id) || id < 1 || !kind || !attemptId) return { ok: false, reason: "Invalid failed delivery." };
  try {
    const [order] = await database()`select status, fulfillment_method from public.orders where id = ${id}`;
    if (!order || order.status !== "dispatched" || order.fulfillment_method !== "delivery") return refused({ ok: false, reason: "Only a dispatched Delivery Order can have a failed delivery." });
    const execute = () => changeStorefrontFailedDelivery(id, update, staff);
    let result: FailedDeliveryResult | ApprovalResult;
    if (update.action === "write-off") {
      const [attempt] = await database()`select id from public.failed_deliveries where id = ${update.attemptId} and order_id = ${id} and rebooked_at is null and (disposition is null or disposition = 'write-off')`;
      if (!attempt) return refused({ ok: false, reason: "Failed attempt was not found or already changed." });
      const [amount] = await database()`select coalesce(sum(quantity::bigint * price_in_centavos), 0)::text as value from public.order_lines where order_id = ${id}`;
      result = await approvals().run(staff, { module: FULFILMENT_MODULE, action: "write-off", targetId: String(id), payload: { attemptId: update.attemptId, source: "failed-delivery" }, amountInCentavos: Number(amount.value) }, options, execute);
    } else result = await execute();
    if (result.ok) {
      // Stock and money decisions keep a pending audit record; the attempt id makes a replay one event.
      await auditFulfilment(id, staff, FAILED_DELIVERY_EVENTS[kind], `${staff.name} ${FAILED_DELIVERY_DONE[kind]} Order #${id}.`,
        { attempt_id: attemptId, ...(update.action === "record" ? { next_step: update.nextStep } : {}) }, attemptId, kind === "restock" || kind === "write-off");
      revalidatePath(`/orders/${id}`);
      revalidatePath("/delivery");
      revalidatePath("/orders");
      return result;
    }
    return refused(result);
  } catch { return refused({ ok: false, reason: "Failed delivery is temporarily unavailable. Refresh the Order before retrying." }); }
}

/** Order-scoped history is retained after rebooking; COD rules can use earlier customer attempts. */
export async function loadFailedDeliveryHistory(id: number) {
  await requireModule(FULFILMENT_MODULE);
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false as const, reason: "Invalid Order number." };
  try {
    const history = await database()`select f.* from public.failed_deliveries f join public.orders o on o.id = f.order_id
      where o.customer_id = (select customer_id from public.orders where id = ${id}) order by f.created_at, f.id`;
    return { ok: true as const, history };
  } catch { return { ok: false as const, reason: "Failed delivery history is temporarily unavailable." }; }
}

const pesos = (centavos: number) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(centavos / 100);

/** The open failed delivery of a dispatched Delivery Order, as the storefront saved it; null when there is none. */
async function openFailure(id: number) {
  const [order] = await database()`select status, fulfillment_method from public.orders where id = ${id}`;
  if (!order || order.status !== "dispatched" || order.fulfillment_method !== "delivery") return null;
  const [attempt] = await database()<{ id: string; next_step: string; disposition: string | null }[]>`
    select id, next_step, disposition from public.failed_deliveries where order_id = ${id} and rebooked_at is null order by created_at desc limit 1`;
  return attempt && !attempt.disposition ? attempt : null;
}

/**
 * A Manager sends the Customer a Xendit pay link to deliver a failed Order again (owner's decision, 2026-12-06). Staff ask a
 * Manager first ("Request approval"). The Manager confirms the goods are still good to send. Moves money and has an outside
 * effect, so it waits for the storefront: never optimistic.
 */
export async function sendRedeliveryFee(id: number, input: { goodsChecked: boolean }, options: ApprovalOptions = {}): Promise<RedeliveryFeeResult | ApprovalResult> {
  const staff = await requireModule(FULFILMENT_MODULE);
  const role = shopRole(staff.role);
  const refused = async <T extends { ok: false; reason: string }>(refusal: T): Promise<T> => {
    if (Number.isSafeInteger(id) && id >= 1 && !(refusal as ApprovalResult).approvalId) {
      await auditFulfilmentDenied(id, staff, "failed_delivery.recorded", "send the redelivery fee for", refusal.reason);
    }
    return refusal;
  };
  if (!canWork(staff)) return refused({ ok: false, reason: READ_ONLY_REASON });
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Order number." };
  if (input?.goodsChecked !== true) return refused({ ok: false, reason: "Confirm the goods are still good to send first." });
  try {
    const attempt = await openFailure(id);
    if (!attempt) return refused({ ok: false, reason: "This Order has no failed delivery to send again. Refresh it before trying again." });
    const execute = () => sendStorefrontRedeliveryFee(id, { staffId: staff.username, staffName: staff.name });
    const result = await approvals().run(staff, { module: FULFILMENT_MODULE, action: "order.redelivery-fee", targetId: String(id), payload: { attemptId: attempt.id }, amountInCentavos: 0 }, options, execute);
    if (!result.ok) return refused(result);
    if ("fee" in result && !result.replayed) {
      await recordAudit(gatewayAuditTrail, {
        module: ORDERS_MODULE, action: "order.delivery_fee_quoted", outcome: "success", actor: staffAuditActor(staff),
        target: { type: "order", id: String(id), display_name: `Order #${id}` },
        description: `${staff.name} sent the Customer a ${pesos(result.fee.amountInCentavos)} redelivery fee pay link for Order #${id}.`,
        metadata: { redelivery: true, attempt_id: attempt.id, fee_id: result.fee.id, amount_in_centavos: result.fee.amountInCentavos, role },
        occurred_at: new Date().toISOString(), operationId: `order:${id}:redelivery-fee:${result.fee.id}`,
      });
    }
    revalidatePath(`/orders/${id}/failed-delivery`);
    return result;
  } catch {
    return refused({ ok: false, reason: "The redelivery fee is temporarily unavailable. Refresh the Order before trying again." });
  }
}

/** Once the redelivery fee is paid, Staff or a Manager book Lalamove again for the Customer's pin. An outside effect: never optimistic. */
export async function rebookLalamove(id: number): Promise<{ ok: true; shareLink: string | null; priceInCentavos: number } | { ok: false; reason: string }> {
  const staff = await requireModule(FULFILMENT_MODULE);
  const refused = async (reason: string) => {
    if (Number.isSafeInteger(id) && id >= 1) await auditFulfilmentDenied(id, staff, "failed_delivery.rebooked", "book Lalamove again for", reason);
    return { ok: false as const, reason };
  };
  if (!canWork(staff)) return refused(READ_ONLY_REASON);
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false, reason: "Invalid Order number." };
  try {
    const attempt = await openFailure(id);
    if (!attempt) return refused("This Order has no failed delivery to book again. Refresh it before trying again.");
    if (attempt.next_step !== "rebook") return refused("The Customer hasn't paid the redelivery fee yet.");
    const booked = await bookStorefrontLalamove(id, { staffId: staff.username, staffName: staff.name });
    if (!booked.ok) return refused(booked.reason);
    await auditFulfilment(id, staff, "failed_delivery.rebooked", `${staff.name} booked Lalamove again for Order #${id} (${pesos(booked.booking.priceInCentavos)}).`,
      { attempt_id: attempt.id, courier: "Lalamove", lalamove_order_id: booked.booking.lalamoveOrderId, price_in_centavos: booked.booking.priceInCentavos }, attempt.id);
    revalidatePath(`/orders/${id}/failed-delivery`);
    revalidatePath(`/orders/${id}`);
    revalidatePath("/delivery");
    return { ok: true, shareLink: booked.booking.shareLink, priceInCentavos: booked.booking.priceInCentavos };
  } catch {
    return refused("Lalamove booking is temporarily unavailable. Refresh the Order before trying again.");
  }
}

/** What the failed-delivery page shows next to the attempt: the redelivery fee and the Ticket CREOMS opened. */
export async function loadRedelivery(id: number): Promise<{ fee: RedeliveryFee | null; feeError: string | null; ticketId: number | null }> {
  await requireModule(FULFILMENT_MODULE);
  const [fee, ticket] = await Promise.all([
    readRedeliveryFee(id),
    ticketsDatabase()<{ id: number }[]>`select id from tickets where order_id = ${id} and subject = ${failedTicketSubject(id)} order by id desc limit 1`.catch(() => []),
  ]);
  return { fee: fee.ok ? fee.fee : null, feeError: fee.ok ? null : fee.reason, ticketId: ticket[0]?.id ?? null };
}
