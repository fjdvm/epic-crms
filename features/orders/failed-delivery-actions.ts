"use server";

import { revalidatePath } from "next/cache";
import { database } from "@/lib/db";
import { requireModule } from "@/lib/portal/staff";
import { FULFILMENT_MODULE, ORDERS_MODULE } from "@/lib/portal/config";
import { canWork, READ_ONLY_REASON } from "@/lib/portal/roles";
import {
  bookStorefrontLalamove, changeFailedDelivery as changeStorefrontFailedDelivery,
  type FailedDeliveryUpdate, type FailedDeliveryResult,
} from "@/lib/storefront";
import { ticketsDatabase } from "@/lib/tickets-db";
import { failedTicketSubject, oldFailedTicketSubject } from "@/features/notifications/failed-delivery-events";
import { approvals } from "@/features/approvals/server";
import { syncCancellationRequests } from "./cancellation-sync";
import { auditFulfilment, auditFulfilmentDenied } from "./fulfilment-audit";
import type { ApprovalOptions, ApprovalResult } from "@/features/approvals/workflow";
import { z } from "zod";
import { plainText } from "@/lib/validation/fields";
import { cleanMessage } from "@/lib/validation/normalize";
import { parseInput } from "@/lib/validation/result";
import { CUSTOMER_MESSAGE_MAX } from "./failed-delivery-limits";

/** What Staff typed when recording a failed delivery; the Customer reads the message. */
const RECORD = z.object({
  action: z.literal("record"),
  attemptId: z.string(),
  reason: plainText({ label: "reason", max: 500, min: 1, emptyMessage: "Choose why the delivery failed." }),
  nextStep: z.enum(["rebook", "request-cancellation"], { error: "Choose what happens next." }),
  customerMessage: z.string({ error: "Write the message to the Customer as text." }).transform(cleanMessage)
    .pipe(z.string().max(CUSTOMER_MESSAGE_MAX, "Keep the message to the Customer to 1,000 characters or fewer.")),
});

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
  if (update.action === "record") {
    const checked = parseInput(RECORD, update);
    if (!checked.ok) return refused({ ok: false, reason: checked.reason });
    update = { ...checked.data, attemptId };
  }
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
        { attempt_id: attemptId, ...(update.action === "record" ? { next_step: "request-cancellation" } : {}) }, attemptId, kind === "restock" || kind === "write-off");
      // Recording it opened the cancellation with refund in the storefront (2026-12-07): bring it into Approvals now.
      if (update.action === "record") await syncCancellationRequests().catch((error) => console.error("The cancellation waits for the next Approvals sync", error));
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

/** For an older attempt set to rebook (before 2026-12-07), Staff or a Manager book Lalamove again for the Customer's pin. An outside effect: never optimistic. */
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
    if (attempt.next_step !== "rebook") return refused("There is no redelivery: this failed delivery is being cancelled and refunded.");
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

/**
 * A redelivery fee sent on 2026-12-06, before redelivery was retired (owner's decision, 2026-12-07). Read-only history; a
 * payment that arrived afterwards is flagged for a Manager to review and refund.
 */
export interface OldRedeliveryFee {
  id: string; amountInCentavos: number; status: "waiting" | "paid" | "expired"; paidAt: string | null; expiresAt: string;
  requestedByName: string; needsManagerReview: boolean;
}

/** What the failed-delivery page shows beside the attempt: the Ticket CREOMS opened, and any old redelivery fees. */
export async function loadFailedDeliveryExtras(id: number): Promise<{ ticketId: number | null; oldFees: OldRedeliveryFee[] }> {
  await requireModule(FULFILMENT_MODULE);
  const [fees, ticket] = await Promise.all([
    database()<Record<string, unknown>[]>`select * from public.order_redelivery_fees where order_id = ${id} order by created_at`.catch(() => []),
    ticketsDatabase()<{ id: number }[]>`select id from tickets where order_id = ${id}
      and subject in (${failedTicketSubject(id)}, ${oldFailedTicketSubject(id)}) order by id desc limit 1`.catch(() => []),
  ]);
  const iso = (v: unknown) => (v ? new Date(v as string | Date).toISOString() : null);
  return {
    ticketId: ticket[0]?.id ?? null,
    oldFees: fees.map((r) => ({
      id: String(r.id), amountInCentavos: Number(r.amount_in_centavos),
      status: r.status === "paid" || r.status === "expired" ? r.status : "waiting",
      paidAt: iso(r.paid_at), expiresAt: iso(r.expires_at) ?? "", requestedByName: String(r.requested_by_name ?? ""),
      needsManagerReview: r.needs_manager_review === true,
    })),
  };
}
