import type { ReturnResolution } from "@/features/returns/returns";
import { createHmac } from "node:crypto";
import { z } from "zod";
import { upstream } from "@/lib/validation/route";

export interface CourierBooking {
  name: "Lalamove" | "Grab" | "J&T Express";
  /** An https share link; optional, and can be added or fixed later while the Order is dispatched. */
  trackingUrl?: string;
  riderName?: string;
  riderPlate?: string;
  riderPhone?: string;
  /** When the Customer should receive the Order, an ISO time with its offset (owner's decision, 2026-12-13). Sent at dispatch only. */
  expectedDeliveryAt?: string;
}

/** The final amounts Staff saw when confirming, in centavos; the storefront checks them against its own figures. */
export interface ConfirmedAmounts { subtotalInCentavos: number; deliveryFeeInCentavos: number; totalInCentavos: number; staffId: string; staffName: string }

/** Cash a Cash on Delivery Order's courier or the shop collected; the storefront saves it with the status in one transaction. */
export interface CodCollection { amountInCentavos: number; staffId: string; staffName: string }

export type OrderStatusUpdate =
  | { status: "preparing"; staffId: string; staffName: string; courier?: never }
  | { status: "confirmed"; amounts: ConfirmedAmounts; deliveryFeeInCentavos?: number; /** The Payment account Staff chose; the Pay your Order email shows only it. */ paymentAccountId?: string; courier?: never }
  | { status: "cancelled"; /** Why Staff rejected or cancelled the Order; the Customer is shown it. */ reason?: string; /** Who cancelled (or approved cancelling) it; a paid Order's refund is named after them. */ staffId?: string; staffName?: string; deliveryFeeInCentavos?: never; courier?: never; amounts?: never }
  | { status: "dispatched"; courier?: CourierBooking; deliveryFeeInCentavos?: never }
  /** A manual booking is proven by the courier's own delivery page (owner's decision, 2026-12-06); Lalamove's are marked delivered by Lalamove. */
  | { status: "delivered"; deliveryProofUrl: string; codCollection?: CodCollection; deliveryFeeInCentavos?: never; courier?: never }
  | { status: "paid"; staffId: string; staffName: string; approvedAnyway?: { reason: string }; deliveryFeeInCentavos?: never; courier?: never };
/**
 * One refund as the storefront keeps it (`order_refunds`). Since 2026-12-13 a Manager sends it by hand and marks it Refunded
 * (rail "manual"); older ones went through Xendit, whose webhook settled them.
 */
export interface StorefrontRefund {
  id: string; orderId: number; source: "cancellation" | "dispatched-cancellation" | "return"; sourceId: string; amountInCentavos: number;
  rail: "xendit-refund" | "xendit-payout" | "manual"; status: "waiting-destination" | "pending" | "succeeded" | "failed" | "manual-done";
  xenditId: string | null; destinationMethod: "gcash" | "maya" | "bank-transfer" | null; destinationMasked: string | null; failureReason: string | null;
  approvedByName: string; createdAt: string; settledAt: string | null;
  /** The full account a Manager sends it to; only Manager-level screens show the whole number. */
  destination?: { method: "gcash" | "maya" | "bank-transfer"; accountName: string; accountNumber: string; bankName: string | null; source: "request" | "saved" | "contact-number" | null } | null;
  /** The transfer's reference number and who marked it Refunded. */
  manualReference?: string | null; recordedByName?: string | null;
}
const REFUND_STATUSES = ["waiting-destination", "pending", "succeeded", "failed", "manual-done"] as const;
/** Text the storefront may leave out: kept when it is text, otherwise null. */
const optionalText = z.string().nullable().catch(null);
/**
 * A refund as the storefront sends it. The fields CREOMS acts on must be right or the whole refund is refused; the
 * descriptive ones fall back to null, and a failure reason is cleaned before Staff read it.
 */
const REFUND = z.looseObject({
  id: z.string().min(1).max(200),
  orderId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  amountInCentavos: z.number().int().max(Number.MAX_SAFE_INTEGER),
  status: z.enum(REFUND_STATUSES),
  rail: z.string(),
  approvedByName: z.string(),
  xenditId: optionalText,
  destinationMasked: optionalText,
  settledAt: optionalText,
  failureReason: optionalText.transform((text) => (text === null ? null : upstream(text, "Xendit refused the refund."))),
  destination: z.object({
    method: z.enum(["gcash", "maya", "bank-transfer"]), accountName: z.string().max(200), accountNumber: z.string().max(60),
    bankName: z.string().max(200).nullable(), source: z.enum(["request", "saved", "contact-number"]).nullable().catch(null),
  }).nullable().catch(null).optional(),
  manualReference: optionalText.optional(),
  recordedByName: optionalText.optional(),
});
/** A refund the storefront sent back, checked field by field; null when it is not one. */
export function parseRefund(value: unknown): StorefrontRefund | null {
  const parsed = REFUND.safeParse(value);
  return parsed.success ? (parsed.data as unknown as StorefrontRefund) : null;
}

export type OrderChangeResult =
  | { ok: true; order: { id: number; status: string; deliveryFeeInCentavos: number | null }; refund?: StorefrontRefund; refundError?: string }
  | { ok: false; reason: string };

/** Mint the storefront's scoped, five-minute HS256 credential for this request. Never sent to a browser. */
const READ_SCOPES: Partial<Record<string, string>> = { stock: "stock:read", xendit: "xendit:read", refunds: "refunds:write", "ticket-replies": "tickets:auto-reply" };

function credential(secret: string, resource: "orders" | "returns" | "stock" | "xendit" | "refunds" | "ticket-replies" = "orders"): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const iat = Math.floor(Date.now() / 1000);
  const input = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    iss: "creoms", aud: `brenraphaels-${resource}`, scope: READ_SCOPES[resource] ?? `${resource}:status`, iat, exp: iat + 300,
  })}`;
  return `${input}.${createHmac("sha256", secret).update(input).digest("base64url")}`;
}

/** The storefront owns all Order writes and Customer emails. Never retry an uncertain write automatically. */
export async function changeOrderStatus(id: number, update: OrderStatusUpdate, responseStatus: string = update.status): Promise<OrderChangeResult> {
  return orderRequest(id, update, "status", responseStatus);
}

export async function cancelStorefrontItems(id: number, lineIds: number[], staff: { id: string; name: string }, expectedStatus: string): Promise<OrderChangeResult> {
  return orderRequest(id, { lineIds, staffId: staff.id, staffName: staff.name, expectedStatus }, "items/cancel");
}

/**
 * The storefront resends under the email's stable id, so asking twice never sends two, and first reconciles the
 * delivery status when Notification already accepted it (then it answers "reconciled" and sends nothing).
 * CREOMS only says who asked and which occurrence.
 */
export async function resendOrderEmail(id: number, email: { kind: string; occurrence: string | null }, staff: { id: string; name: string }): Promise<{ ok: true; reconciled: boolean } | { ok: false; reason: string }> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not confirm the resend. Refresh the Order before trying again.";
  try {
    const response = await fetch(new URL(`/api/internal/orders/${id}/email/resend`, origin), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret)}` },
      body: JSON.stringify({ kind: email.kind, occurrence: email.occurrence, staffId: staff.id, staffName: staff.name }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, "Storefront refused the resend.") };
    if (body?.id !== id || body.kind !== email.kind || (body.occurrence ?? null) !== email.occurrence) return { ok: false, reason: uncertain };
    if (body.status !== "sent" && body.status !== "reconciled") return { ok: false, reason: "The email could not be sent again. Try again later." };
    return { ok: true, reconciled: body.status === "reconciled" };
  } catch {
    return { ok: false, reason: uncertain };
  }
}

/** The storefront reads a confirmation's amounts as flat fields, not as a nested `amounts` object. */
function wireBody(update: object): object {
  if (!("status" in update) || update.status !== "confirmed" || !("amounts" in update) || !update.amounts) return update;
  const { amounts, ...rest } = update as { amounts: ConfirmedAmounts };
  return {
    ...rest,
    subtotalInCentavos: amounts.subtotalInCentavos,
    deliveryFeeInCentavos: amounts.deliveryFeeInCentavos,
    totalInCentavos: amounts.totalInCentavos,
    staffId: amounts.staffId,
    staffName: amounts.staffName,
  };
}

async function orderRequest(id: number, update: OrderStatusUpdate | { lineIds: number[]; staffId: string; staffName: string; expectedStatus: string }, path = "status", responseStatus?: string): Promise<OrderChangeResult & { rejections?: number }> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  try {
    const response = await fetch(new URL(`/api/internal/orders/${id}/${path}`, origin), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret)}` },
      body: JSON.stringify(wireBody(update)), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, "Storefront refused the change.") };
    if (("status" in update && update.status === "preparing" && (
      body.packedBy?.id !== update.staffId || body.packedBy?.name !== update.staffName ||
      typeof body.packedBy?.at !== "string" || !Number.isFinite(Date.parse(body.packedBy.at)))) ||
      ("status" in update && update.status === "delivered" && body.deliveryProofUrl !== update.deliveryProofUrl) ||
      body.id !== id || ("status" in update ? body.status !== (responseStatus ?? update.status) : !["placed", "confirmed", "awaiting payment", "paid", "preparing"].includes(body.status)) ||
      ("courier" in update && update.courier !== undefined && (body.courier?.name !== update.courier.name || (body.courier?.trackingUrl ?? undefined) !== update.courier.trackingUrl)) ||
      ("deliveryFeeInCentavos" in update && update.deliveryFeeInCentavos !== undefined && body.deliveryFeeInCentavos !== update.deliveryFeeInCentavos) ||
      ("amounts" in update && update.amounts !== undefined && body.totalInCentavos !== undefined && body.totalInCentavos !== update.amounts.totalInCentavos) ||
      !(body.deliveryFeeInCentavos === null || Number.isSafeInteger(body.deliveryFeeInCentavos))) {
      return { ok: false, reason: "Storefront did not confirm the change. Refresh the Order before trying again." };
    }
    if (path === "payment-proof/reject") {
      if (body.status !== "awaiting payment" || !Number.isSafeInteger(body.rejections) || body.rejections < 1) {
        return { ok: false, reason: "Storefront did not confirm the change. Refresh the Order before trying again." };
      }
      return { ok: true, order: { id: body.id, status: body.status, deliveryFeeInCentavos: body.deliveryFeeInCentavos }, rejections: body.rejections };
    }
    const refund = parseRefund(body.refund);
    return {
      ok: true, order: { id: body.id, status: body.status, deliveryFeeInCentavos: body.deliveryFeeInCentavos },
      ...(refund ? { refund } : {}), ...(typeof body.refundError === "string" ? { refundError: body.refundError } : {}),
    };
  } catch {
    return { ok: false, reason: "Storefront could not confirm the change. Refresh the Order before trying again." };
  }
}

/**
 * Staff add or fix the booking of an Order that is still dispatched. The storefront saves it in one transaction and does
 * not email the Customer again. Not optimistic on the storefront side: CREOMS shows the change at once and rolls it back if this refuses.
 */
export async function changeOrderCourier(id: number, change: { courier: CourierBooking; staffId: string; staffName: string }): Promise<OrderChangeResult> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not confirm the change. Refresh the Order before trying again.";
  try {
    const response = await fetch(new URL(`/api/internal/orders/${id}/courier`, origin), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret)}` },
      body: JSON.stringify(change), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, "Storefront refused the change.") };
    if (body?.id !== id || body.status !== "dispatched" || body.courier?.name !== change.courier.name ||
      (body.courier?.trackingUrl ?? undefined) !== change.courier.trackingUrl) return { ok: false, reason: uncertain };
    return { ok: true, order: { id, status: "dispatched", deliveryFeeInCentavos: Number.isSafeInteger(body.deliveryFeeInCentavos) ? body.deliveryFeeInCentavos : null } };
  } catch {
    return { ok: false, reason: uncertain };
  }
}

export type LalamoveLive = {
  lalamoveOrderId: string;
  status: string;
  shareLink: string | null;
  priceInCentavos: number;
  checkoutQuoteInCentavos: number | null;
  price: { base: number | null; extraMileage: number | null; surcharge: number | null; total: number } | null;
  distanceMeters: number | null;
  stops: { lat: number | null; lng: number | null; address: string | null; pod: { status: string; image: string | null; deliveredAt: string | null } | null }[];
  rider: { name: string | null; phone: string | null; plate: string | null; photo: string | null; location: { lat: number; lng: number; updatedAt: string | null } | null } | null;
  podImageUrl: string | null;
  bookedByName: string;
  bookedAt: string;
  updatedAt: string;
  completedAt: string | null;
  /** False when Lalamove could not be reached: only what the shop saved. */
  live: boolean;
  /** The road route the storefront read (fjdvm/epic-crms#842); `approximate` when it is straight lines. Null when there is none. */
  route: DeliveryRoute | null;
};
/** [lat, lng] pairs, ready for Leaflet. */
export type DeliveryRoute = { line: [number, number][]; distanceMeters: number | null; durationSeconds: number | null; approximate: boolean };

/** Only a well-formed route is drawn; anything else is treated as none (the map then draws a straight dashed line between the pins). */
export function parseRoute(value: unknown): DeliveryRoute | null {
  if (!value || typeof value !== "object") return null;
  const route = value as { line?: unknown; distanceMeters?: unknown; durationSeconds?: unknown; approximate?: unknown };
  if (!Array.isArray(route.line) || route.line.length < 2 || route.line.length > 20_000) return null;
  const line = route.line.filter((point): point is [number, number] => Array.isArray(point) && point.length === 2 &&
    point.every((n) => typeof n === "number" && Number.isFinite(n)) && Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180);
  if (line.length !== route.line.length) return null;
  return { line, distanceMeters: numberOrNull(route.distanceMeters), durationSeconds: numberOrNull(route.durationSeconds), approximate: route.approximate !== false };
}
export type LalamoveLiveRead = { ok: true; details: LalamoveLive | null } | { ok: false; reason: string };

const httpsOrNull = (value: unknown) => typeof value === "string" && value.startsWith("https://") ? value : null;
const numberOrNull = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;

/**
 * The missed-webhook check for Lalamove: asks the storefront to read back every booking still under way and apply it as
 * Lalamove's webhook would, so a delivery Lalamove completed moves to Completed. Started after the Orders or Delivery page
 * renders (never on a timer, never waited on); the storefront runs it at most once a minute and signals the Staff socket
 * only when an Order changed. Failures are logged and change nothing.
 */
export async function reconcileStorefrontLalamove(): Promise<void> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return;
  try {
    const response = await fetch(new URL("/api/internal/lalamove/reconcile", origin), {
      method: "POST", headers: { Authorization: `Bearer ${credential(secret)}` }, cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok && response.status !== 404) console.error(`Lalamove bookings could not be checked (${response.status})`);
  } catch (error) {
    console.error("Lalamove bookings could not be checked", error);
  }
}

/**
 * Read-only: what Lalamove reports now about the Order's booking (stops, price, proof of delivery, the rider and their last
 * position), through the storefront, which holds the keys. Asked when someone opens or refreshes the Delivery page, never on a timer.
 * `details: null` means the Order was never booked in the app.
 */
export async function readLalamoveDetails(id: number): Promise<LalamoveLiveRead> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  try {
    const response = await fetch(new URL(`/api/internal/orders/${id}/lalamove`, origin), {
      headers: { Authorization: `Bearer ${credential(secret)}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000),
    });
    if (response.status === 404) return { ok: true, details: null };
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, "Lalamove details could not be read.") };
    if (typeof body?.lalamoveOrderId !== "string" || !Number.isSafeInteger(body.priceInCentavos)) return { ok: false, reason: "Lalamove details could not be read." };
    const stops = Array.isArray(body.stops) ? body.stops : [];
    const rider = body.rider && typeof body.rider === "object" ? body.rider : null;
    const location = rider?.location && numberOrNull(rider.location.lat) !== null && numberOrNull(rider.location.lng) !== null
      ? { lat: rider.location.lat, lng: rider.location.lng, updatedAt: typeof rider.location.updatedAt === "string" ? rider.location.updatedAt : null } : null;
    return { ok: true, details: {
      lalamoveOrderId: body.lalamoveOrderId, status: String(body.status ?? ""), shareLink: httpsOrNull(body.shareLink),
      priceInCentavos: body.priceInCentavos, checkoutQuoteInCentavos: numberOrNull(body.checkoutQuoteInCentavos),
      price: body.price && Number.isSafeInteger(body.price.total) ? {
        base: numberOrNull(body.price.base), extraMileage: numberOrNull(body.price.extraMileage), surcharge: numberOrNull(body.price.surcharge), total: body.price.total,
      } : null,
      distanceMeters: numberOrNull(body.distanceMeters),
      stops: stops.map((stop: Record<string, unknown> & { pod?: Record<string, unknown> | null }) => ({
        lat: numberOrNull(stop.lat), lng: numberOrNull(stop.lng), address: typeof stop.address === "string" ? stop.address : null,
        pod: stop.pod && typeof stop.pod.status === "string" ? {
          status: stop.pod.status, image: httpsOrNull(stop.pod.image), deliveredAt: typeof stop.pod.deliveredAt === "string" ? stop.pod.deliveredAt : null,
        } : null,
      })),
      rider: rider ? {
        name: typeof rider.name === "string" ? rider.name : null, phone: typeof rider.phone === "string" ? rider.phone : null,
        plate: typeof rider.plate === "string" ? rider.plate : null, photo: httpsOrNull(rider.photo), location,
      } : null,
      podImageUrl: httpsOrNull(body.podImageUrl),
      bookedByName: String(body.bookedByName ?? ""), bookedAt: String(body.bookedAt ?? ""), updatedAt: String(body.updatedAt ?? ""),
      completedAt: typeof body.completedAt === "string" ? body.completedAt : null,
      live: body.live === true,
      route: parseRoute(body.route),
    } };
  } catch {
    return { ok: false, reason: "Lalamove details could not be read. Try Refresh." };
  }
}

/**
 * Read-only: the road route from the shop to the Order's checkout pin, through the storefront (which holds the routing key),
 * for when Lalamove gives no live route: a manual booking, or Lalamove not answering (#842). Asked when someone opens or
 * refreshes the Delivery page, never on a timer. Null on any failure, so the map falls back to a straight dashed line.
 */
export async function readDeliveryRoute(id: number): Promise<DeliveryRoute | null> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return null;
  try {
    const response = await fetch(new URL(`/api/internal/orders/${id}/route`, origin), {
      headers: { Authorization: `Bearer ${credential(secret)}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const body = await response.json();
    return parseRoute(body?.route);
  } catch {
    return null;
  }
}

/** Staff record the cash collected on a Cash on Delivery Order that Lalamove delivered. Money: the caller waits for this answer. */
export async function recordStorefrontCodCash(id: number, cash: CodCollection): Promise<{ ok: true; replayed: boolean } | { ok: false; reason: string }> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  try {
    const response = await fetch(new URL(`/api/internal/orders/${id}/cod-collection`, origin), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret)}` },
      body: JSON.stringify(cash), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, "The store refused the cash record.") };
    return { ok: true, replayed: body?.replayed === true };
  } catch {
    return { ok: false, reason: "The store could not confirm the cash record. Refresh the Order before trying again." };
  }
}

export type ReturnDecision =
  | { status: "approved"; goodsRequired: boolean; finalResolution?: ReturnResolution }
  | { status: "declined"; declineReason: string }
  | { status: "goods received" }
  | { status: "refunded"; refundProofFileId: string; deliveryFeeReason?: string;
    /** What Staff recorded: the amount sent, how, on what date and under what reference (epic-crms#613). */
    refundAmountInCentavos: number; refundPaidMethod: string; refundedOn: string; refundReference: string };
export type ReturnStatusUpdate = ReturnDecision & { staffId: string; staffName: string };
export type ReturnChangeResult =
  | { ok: true; return: { id: number; status: ReturnStatusUpdate["status"] } }
  | { ok: false; reason: string };

/**
 * Reopen for review (2026-12-08): sends a Return the Lot check rejected back to Pending Review with the Manager's note.
 * The storefront refuses any other rejection, and tells the Customer it is being reviewed again.
 */
export async function reopenStorefrontReturn(id: number, input: { staffId: string; staffName: string; reopenNote: string }): Promise<{ ok: true } | { ok: false; reason: string }> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not confirm the reopen. Refresh the Return before trying again.";
  try {
    const response = await fetch(new URL(`/api/internal/returns/${id}/reopen`, origin), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret, "returns")}` },
      body: JSON.stringify(input), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, "Storefront refused the reopen.") };
    if (body?.id !== id || body.status !== "requested" || body.actedBy?.id !== input.staffId || body.actedBy?.name !== input.staffName) {
      return { ok: false, reason: uncertain };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: uncertain };
  }
}

/** The storefront commits the decision, history and Customer notifications together. */
export async function changeReturnStatus(id: number, update: ReturnStatusUpdate): Promise<ReturnChangeResult> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not confirm the change. Refresh the Return before trying again.";
  try {
    const response = await fetch(new URL(`/api/internal/returns/${id}/status`, origin), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret, "returns")}` },
      body: JSON.stringify(update), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, "Storefront refused the change.") };
    if (body?.id !== id || body.status !== update.status ||
      (update.status === "approved" && (body.goodsRequired !== update.goodsRequired || body.finalResolution !== update.finalResolution)) ||
      (update.status === "refunded" && (body.refundProofFileId !== update.refundProofFileId ||
        body.refundAmountInCentavos !== update.refundAmountInCentavos || body.refundPaidMethod !== update.refundPaidMethod ||
        body.refundedOn !== update.refundedOn || body.refundReference !== update.refundReference ||
        (update.deliveryFeeReason ? !(Number.isSafeInteger(body.refundDeliveryFeeInCentavos) && body.refundDeliveryFeeInCentavos >= 0) : false))) ||
      (update.status === "declined" && body.declineReason !== update.declineReason) ||
      body.actedBy?.id !== update.staffId || body.actedBy?.name !== update.staffName ||
      typeof body.actedBy?.at !== "string" || !Number.isFinite(Date.parse(body.actedBy.at))) {
      return { ok: false, reason: uncertain };
    }
    return { ok: true, return: { id, status: update.status } };
  } catch {
    return { ok: false, reason: uncertain };
  }
}

/** What the IMS holds for one Size, or nulls when the IMS could not answer for it. */
export interface ImsSizeStock { sizeId: number; quantity: number | null; reserved: number | null; available: number | null }

/**
 * Reads IMS stock through the storefront, which holds the IMS credential and the Size mapping.
 * Called when Staff open a page, never on a timer. Null means the storefront could not be reached.
 * Ids are storefront Size ids (Order lines); the Stock page uses readProductStock with IMS product ids.
 */
export const readStock = (sizeIds: number[]): Promise<Map<number, ImsSizeStock> | null> =>
  readStockBy({ param: "sizeIds", list: "sizes", id: "sizeId" }, sizeIds);

/** The same read by IMS product id, which needs no Size mapping. The result's `sizeId` is the IMS product id. */
export const readProductStock = (productIds: number[]): Promise<Map<number, ImsSizeStock> | null> =>
  readStockBy({ param: "productIds", list: "products", id: "productId" }, productIds);

const quantityOrNull = (value: unknown): number | null => (Number.isSafeInteger(value) ? (value as number) : null);

async function readStockBy(
  mode: { param: string; list: string; id: string },
  ids: number[],
): Promise<Map<number, ImsSizeStock> | null> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32 || ids.length === 0) return null;
  try {
    const found = new Map<number, ImsSizeStock>();
    // The storefront answers at most 200 ids per request.
    for (let start = 0; start < ids.length; start += 200) {
      const url = new URL("/api/internal/stock", origin);
      url.searchParams.set(mode.param, ids.slice(start, start + 200).join(","));
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${credential(secret, "stock")}` },
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        console.error(`The storefront stock read answered ${response.status}`);
        return null;
      }
      const body = await response.json();
      if (!Array.isArray(body[mode.list])) {
        console.error(`The storefront stock read answered without a ${mode.list} list`);
        return null;
      }
      for (const item of body[mode.list] as Record<string, unknown>[]) {
        const id = item[mode.id];
        if (!Number.isSafeInteger(id)) continue;
        found.set(id as number, {
          sizeId: id as number, quantity: quantityOrNull(item.quantity), reserved: quantityOrNull(item.reserved), available: quantityOrNull(item.available),
        });
      }
    }
    return found;
  } catch (error) {
    console.error("The storefront stock read failed", error);
    return null;
  }
}

/** One Size the IMS holds, as its product feed lists it. A blank Variant is one unlabelled default Size. */
export interface ImsProduct { productId: number; name: string; variant: string | null; image: string | null; price: number | null; active: boolean }

/**
 * Reads the IMS product feed through the storefront, which holds the IMS credential. Called when Staff open
 * the page, never on a timer. Null means the feed could not be read, so the page lists nothing and says the IMS could not be reached.
 */
export async function readProductFeed(): Promise<ImsProduct[] | null> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return null;
  try {
    const response = await fetch(new URL("/api/internal/products", origin), {
      headers: { Authorization: `Bearer ${credential(secret, "stock")}` },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error(`The storefront product feed answered ${response.status}`);
      return null;
    }
    const body = await response.json();
    if (!Array.isArray(body.products)) {
      console.error("The storefront product feed answered without a products list");
      return null;
    }
    return (body.products as Record<string, unknown>[]).flatMap((item) =>
      Number.isSafeInteger(item.productId) ? [{
        productId: item.productId as number,
        name: typeof item.name === "string" ? item.name.trim() : "",
        variant: typeof item.variant === "string" && item.variant.trim() ? item.variant.trim() : null,
        image: typeof item.image === "string" && item.image.trim() ? item.image : null,
        price: typeof item.price === "number" && Number.isFinite(item.price) && item.price > 0 ? item.price : null,
        active: item.active !== false,
      }] : []);
  } catch (error) {
    console.error("The storefront product feed failed", error);
    return null;
  }
}

/** One line of the shop's Xendit ledger, as the storefront reads it. Centavos. */
export interface XenditTransaction {
  id: string;
  /** Xendit's type: PAYMENT, TOPUP, REFUND, DISBURSEMENT, … */
  type: string;
  /** Xendit's status: SUCCESSFUL, PENDING, FAILED, VOIDED, REVERSED. */
  status: string;
  amountInCentavos: number;
  channelCode: string | null;
  channelCategory: string | null;
  referenceId: string | null;
  createdAt: Date;
}

export interface XenditLedger {
  transactions: XenditTransaction[];
  /** Xendit had more than the storefront reads at once (500); totals cover only what was read. */
  truncated: boolean;
  balanceInCentavos: number;
  testMode: boolean;
}

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/**
 * Why the ledger could not be read: Xendit limited requests (429), refused the storefront's key (401/403), failed on
 * its side (any other answer from Xendit), or Xendit or the storefront could not be reached at all.
 */
export type XenditLedgerFailure = "rate-limited" | "key-refused" | "xendit-error" | "unreachable";

/** The storefront passes Xendit's own HTTP status back with its 502; nothing else is read from it. */
export function xenditLedgerFailure(xenditStatus: unknown): XenditLedgerFailure {
  if (typeof xenditStatus !== "number") return "unreachable";
  if (xenditStatus === 429) return "rate-limited";
  if (xenditStatus === 401 || xenditStatus === 403) return "key-refused";
  return "xendit-error";
}

/** Xendit's balance on its own, when the balance answered but the transaction list did not. Centavos. */
export interface XenditBalance { balanceInCentavos: number; testMode: boolean }

export type XenditLedgerRead =
  | { ok: true; ledger: XenditLedger }
  | { ok: false; failure: XenditLedgerFailure; balance?: XenditBalance };

/**
 * Reads the shop's Xendit transactions created in [from, to) and its live cash balance through the storefront,
 * which holds the Xendit key. Read-only; only a Manager's "Sync with Xendit" calls it, never on a timer.
 * When it cannot be read it says why, so the Manager knows whether to wait, retry or check the key.
 */
export async function readXenditLedger(range: { from?: Date; to?: Date } = {}): Promise<XenditLedgerRead> {
  const unreachable = { ok: false, failure: "unreachable" } as const;
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return unreachable;
  try {
    const url = new URL("/api/internal/xendit/transactions", origin);
    if (range.from) url.searchParams.set("from", range.from.toISOString());
    if (range.to) url.searchParams.set("to", range.to.toISOString());
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${credential(secret, "xendit")}` },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      const failed = await response.json().catch(() => null) as { xenditStatus?: unknown; xenditCode?: unknown } | null;
      console.error(`The storefront Xendit ledger answered ${response.status}`,
        failed?.xenditStatus ? `(Xendit ${String(failed.xenditStatus)}${failed.xenditCode ? ` ${String(failed.xenditCode)}` : ""})` : "");
      if (response.status !== 502) return unreachable;
      // Xendit's balance can answer while its transaction list fails; the storefront then sends the balance alone.
      const balance = failed && Number.isSafeInteger((failed as { balanceInCentavos?: unknown }).balanceInCentavos)
        ? { balanceInCentavos: (failed as { balanceInCentavos: number }).balanceInCentavos, testMode: (failed as { testMode?: unknown }).testMode === true }
        : undefined;
      return { ok: false, failure: xenditLedgerFailure(failed?.xenditStatus), ...(balance ? { balance } : {}) };
    }
    const body = await response.json();
    if (!Array.isArray(body.transactions) || !Number.isSafeInteger(body.balanceInCentavos)) {
      console.error("The storefront Xendit ledger answered without transactions or a balance");
      return unreachable;
    }
    const transactions = (body.transactions as Record<string, unknown>[]).flatMap((item): XenditTransaction[] => {
      const createdAt = new Date(String(item.createdAt));
      const id = text(item.id);
      if (!id || !text(item.type) || !text(item.status) || !Number.isSafeInteger(item.amountInCentavos) || Number.isNaN(createdAt.getTime())) return [];
      return [{
        id, type: text(item.type)!, status: text(item.status)!, amountInCentavos: item.amountInCentavos as number,
        channelCode: text(item.channelCode), channelCategory: text(item.channelCategory), referenceId: text(item.referenceId), createdAt,
      }];
    });
    return { ok: true, ledger: { transactions, truncated: body.truncated === true, balanceInCentavos: body.balanceInCentavos, testMode: body.testMode === true } };
  } catch (error) {
    console.error("The storefront Xendit ledger failed", error);
    return unreachable;
  }
}

/** One Xendit transaction in full, as the storefront reads it for the transaction page. Centavos. */
export interface XenditTransactionDetail extends XenditTransaction {
  productId: string | null;
  accountIdentifier: string | null;
  netAmountInCentavos: number | null;
  /** PENDING, EARLY_SETTLED or SETTLED; null for money out. */
  settlementStatus: string | null;
  estimatedSettlementAt: Date | null;
  updatedAt: Date | null;
  fee: { xenditFeeInCentavos: number; vatInCentavos: number; withholdingTaxInCentavos: number; thirdPartyWithholdingTaxInCentavos: number; status: string | null } | null;
  paymentRequestId: string | null;
  captureId: string | null;
  paymentLinkId: string | null;
  reusablePaymentLinkId: string | null;
}

/** What the payment provider reported for the payment: its receipt number and the payer's account, last 4 digits only. */
export interface XenditPaymentDetail {
  paymentId: string | null;
  status: string | null;
  description: string | null;
  receiptId: string | null;
  issuerName: string | null;
  payerAccountLast4: string | null;
}

export type XenditTransactionRead =
  | { ok: true; transaction: XenditTransactionDetail; payment: XenditPaymentDetail | null; testMode: boolean }
  | { ok: false; reason: "not-found" | "unreachable" };

const when = (value: unknown): Date | null => {
  const date = typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};
const centavos = (value: unknown): number | null => (Number.isSafeInteger(value) ? (value as number) : null);

/**
 * Reads one Xendit transaction in full through the storefront, which holds the Xendit key. Read-only; called when
 * Staff open a transaction, never on a timer. "not-found" when Xendit has no such transaction.
 */
export async function readXenditTransaction(id: string): Promise<XenditTransactionRead> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "unreachable" };
  try {
    const response = await fetch(new URL(`/api/internal/xendit/transactions/${encodeURIComponent(id)}`, origin), {
      headers: { Authorization: `Bearer ${credential(secret, "xendit")}` },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 404 || response.status === 400) return { ok: false, reason: "not-found" };
    if (!response.ok) {
      console.error(`The storefront Xendit transaction answered ${response.status}`);
      return { ok: false, reason: "unreachable" };
    }
    const body = await response.json();
    const t = body?.transaction as Record<string, unknown> | undefined;
    const createdAt = when(t?.createdAt);
    if (!t || text(t.id) !== id || !text(t.type) || !text(t.status) || !Number.isSafeInteger(t.amountInCentavos) || !createdAt) {
      console.error("The storefront Xendit transaction answered without a transaction");
      return { ok: false, reason: "unreachable" };
    }
    const fee = t.fee && typeof t.fee === "object" ? t.fee as Record<string, unknown> : null;
    const p = body.payment && typeof body.payment === "object" ? body.payment as Record<string, unknown> : null;
    return {
      ok: true,
      testMode: body.testMode === true,
      transaction: {
        id, type: text(t.type)!, status: text(t.status)!, amountInCentavos: t.amountInCentavos as number,
        channelCode: text(t.channelCode), channelCategory: text(t.channelCategory), referenceId: text(t.referenceId), createdAt,
        productId: text(t.productId), accountIdentifier: text(t.accountIdentifier), netAmountInCentavos: centavos(t.netAmountInCentavos),
        settlementStatus: text(t.settlementStatus), estimatedSettlementAt: when(t.estimatedSettlementAt), updatedAt: when(t.updatedAt),
        fee: fee ? {
          xenditFeeInCentavos: centavos(fee.xenditFeeInCentavos) ?? 0, vatInCentavos: centavos(fee.vatInCentavos) ?? 0,
          withholdingTaxInCentavos: centavos(fee.withholdingTaxInCentavos) ?? 0, thirdPartyWithholdingTaxInCentavos: centavos(fee.thirdPartyWithholdingTaxInCentavos) ?? 0,
          status: text(fee.status),
        } : null,
        paymentRequestId: text(t.paymentRequestId), captureId: text(t.captureId), paymentLinkId: text(t.paymentLinkId), reusablePaymentLinkId: text(t.reusablePaymentLinkId),
      },
      payment: p ? {
        paymentId: text(p.paymentId), status: text(p.status), description: text(p.description), receiptId: text(p.receiptId), issuerName: text(p.issuerName),
        // Never more than the last four digits, whatever the storefront sends.
        payerAccountLast4: text(p.payerAccountLast4)?.slice(-4) ?? null,
      } : null,
    };
  } catch (error) {
    console.error("The storefront Xendit transaction failed", error);
    return { ok: false, reason: "unreachable" };
  }
}

export type FailedDeliveryUpdate =
  // The storefront decides the next step from the reason (2026-12-07); CREOMS sends the same, so an older storefront agrees.
  | { action: "record"; attemptId: string; reason: string; nextStep: "rebook" | "request-cancellation"; customerMessage: string }
  | { action: "rebook"; attemptId: string; courier: CourierBooking }
  | { action: "restock" | "write-off"; attemptId: string };
export type FailedDeliveryResult = { ok: true; attemptId: string } | { ok: false; reason: string };

/** Stable attempt references make explicit recovery safe. No automatic retry of outside effects. */
export async function changeFailedDelivery(id: number, update: FailedDeliveryUpdate, staff: { id: string; name: string }): Promise<FailedDeliveryResult> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not confirm the failed delivery. Refresh the Order before retrying with the same attempt reference.";
  try {
    const response = await fetch(new URL(`/api/internal/orders/${id}/failed-delivery`, origin), {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret)}` },
      body: JSON.stringify({ ...update, staffId: staff.id, staffName: staff.name }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, uncertain) };
    if (body?.id !== id || body.status !== "dispatched" || body.attemptId !== update.attemptId || body.action !== update.action) return { ok: false, reason: uncertain };
    return { ok: true, attemptId: body.attemptId };
  } catch { return { ok: false, reason: uncertain }; }
}

/** Why written-off goods never came back, recorded by the settling Manager (epic-crms#913). */
export type LossReason = "lost-by-courier" | "kept-by-rider" | "perishable";
export type CancellationDecision = { requestId: string; stockOutcome: "restock" | "write-off"; refundMethod: string | null; refundProofFileId: string | null; lossReason?: LossReason | null };
/** One written-off line's company-loss Stock Write-Off in IMS: pending, sent (with its number) or failed (with why). */
export type LossWriteOffItem = { orderLineId: number | null; productName: string; quantity: number; state: "pending" | "sent" | "failed"; number: string | null; error: string | null };
/** What happened to the Lalamove booking when a Manager approved cancelling a dispatched Order (epic-crms#914). */
export type CourierCancel = { outcome: "cancelled" | "refused" | "none"; reason: string | null; bookingId: string | null };
export type CancellationResult = { ok: true; requestId: string; status: string; writeOffs?: LossWriteOffItem[]; courierCancel?: CourierCancel; reopened?: boolean } | { ok: false; reason: string };

/** Stable request IDs make explicit recovery safe; never automatically retry a cancellation. */
export async function changeDispatchedCancellation(id: number, input: { action: "request"; reason: string } | { action: "decide"; requestId: string; decision: "approved" | "declined"; reason: string } | ({ action: "settle" } & CancellationDecision), staff: { id: string; name: string }): Promise<CancellationResult> {
  const origin = process.env.CREOMS_STOREFRONT_URL, secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not confirm the cancellation. Refresh the Order before trying again.";
  try {
    const response = await fetch(new URL(`/api/internal/orders/${id}/cancellation`, origin), {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret)}` },
      // A settlement's company-loss write-offs go to IMS before the storefront answers, so it may take longer.
      body: JSON.stringify({ ...input, staffId: staff.id, staffName: staff.name }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(input.action === "settle" ? 30_000 : 10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, uncertain) };
    if (body.id !== id || typeof body.requestId !== "string" || (input.action === "request" ? !["waiting-manager", "approved", "declined"].includes(body.status) : body.status !== (input.action === "decide" ? input.decision : "cancelled")) ||
      input.action === "settle" && (body.requestId !== input.requestId || body.stockOutcome !== input.stockOutcome || body.refundMethod !== input.refundMethod || body.refundProofFileId !== input.refundProofFileId || (body.lossReason ?? null) !== (input.lossReason ?? null))) return { ok: false, reason: uncertain };
    const courier = body.courierCancel;
    const courierCancel = courier && ["cancelled", "refused", "none"].includes(courier.outcome)
      ? { outcome: courier.outcome, reason: typeof courier.reason === "string" ? courier.reason : null, bookingId: typeof courier.bookingId === "string" ? courier.bookingId : null } as CourierCancel
      : undefined;
    return { ok: true, requestId: body.requestId, status: body.status, ...(body.reopened === true ? { reopened: true } : {}), ...(Array.isArray(body.writeOffs) ? { writeOffs: body.writeOffs as LossWriteOffItem[] } : {}), ...(courierCancel ? { courierCancel } : {}) };
  } catch { return { ok: false, reason: uncertain }; }
}

/**
 * Staff asked a Manager to cancel an Order before dispatch (owner's request, 2026-12-13): the storefront shows the Customer
 * "Cancellation in review" with the reason, and hides it again when a Manager declines. It never changes the Order.
 */
export async function changeCancelReview(id: number, input: { action: "open"; requestId: string; reason: string } | { action: "close"; requestId: string }): Promise<{ ok: true } | { ok: false; reason: string }> {
  const origin = process.env.CREOMS_STOREFRONT_URL, secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not show the Customer the cancellation review.";
  try {
    const response = await fetch(new URL(`/api/internal/orders/${id}/cancel-review`, origin), {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret)}` },
      body: JSON.stringify(input), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || body?.id !== id) return { ok: false, reason: upstream(body?.error, uncertain) };
    return { ok: true };
  } catch { return { ok: false, reason: uncertain }; }
}

/** What Staff or a Manager decided on a Customer's cancellation request (before payment or preparing). Approving cancels the Order; declining needs a reason. */
export type CancelRequestDecision = { requestId: string; decision: "approved" } | { requestId: string; decision: "declined"; reason: string };

/** The storefront cancels the Order, releases its stock and emails the Customer on approval; never retried automatically. */
export async function decideCancelRequest(id: number, input: CancelRequestDecision, staff: { id: string; name: string }): Promise<OrderChangeResult> {
  const origin = process.env.CREOMS_STOREFRONT_URL, secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not confirm the decision. Refresh the Order before trying again.";
  try {
    const response = await fetch(new URL(`/api/internal/orders/${id}/cancel-request`, origin), {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret)}` },
      body: JSON.stringify({ ...input, staffId: staff.id, staffName: staff.name }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, uncertain) };
    if (body.id !== id || body.requestId !== input.requestId || body.status !== input.decision) return { ok: false, reason: uncertain };
    // Approving a paid Order refunds it through Xendit, named after the Manager; a refund that could not start comes back as refundError.
    const refund = parseRefund(body.refund);
    return {
      ok: true, order: { id, status: input.decision === "approved" ? "cancelled" : "unchanged", deliveryFeeInCentavos: null },
      ...(refund ? { refund } : {}), ...(typeof body.refundError === "string" ? { refundError: body.refundError } : {}),
    };
  } catch { return { ok: false, reason: uncertain }; }
}

export type ReturnInspectionUpdate =
  | { action: "inspect"; inspectionId: string; items: { orderLineId: number; condition: "sellable" | "damaged" }[] }
  | { action: "write-off"; inspectionId: string };
export type ReturnInspectionResult = { ok: true; inspectionId: string } | { ok: false; reason: string };

/**
 * The storefront records each whole line item as sellable or damaged and adds sellable stock back through the IMS;
 * it also carries out an approved write-off and emails the Customer once. A stable inspectionId makes explicit recovery safe.
 * CREOMS never repeats an uncertain request on its own.
 */
export async function inspectStorefrontReturn(id: number, update: ReturnInspectionUpdate, staff: { id: string; name: string }): Promise<ReturnInspectionResult> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not confirm the inspection. Refresh the Return before retrying with the same inspection reference.";
  try {
    const response = await fetch(new URL(`/api/internal/returns/${id}/inspection`, origin), {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret, "returns")}` },
      body: JSON.stringify({ ...update, staffId: staff.id, staffName: staff.name }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, uncertain) };
    if (body?.id !== id || body.inspectionId !== update.inspectionId || body.action !== update.action) return { ok: false, reason: uncertain };
    return { ok: true, inspectionId: body.inspectionId };
  } catch { return { ok: false, reason: uncertain }; }
}

/**
 * Whether a returned item's lot code is in IMS and holds that product (owner's decision, 2026-12-06), and whether IMS's
 * expiry for the lot matches the date the Customer entered (`expiry-mismatch`, owner's decision, 2026-12-11).
 */
export type ReturnLotCheck = {
  orderLineId: number; lotCode: string | null;
  result: "found" | "expiry-mismatch" | "other-product" | "not-found" | "missing" | "unavailable";
  /** IMS's expiry for the lot; `customerExpiryDate` is the one date the Customer entered for the Return. */
  expiryDate?: string | null; customerExpiryDate?: string | null; productionDate?: string | null; quantityRemaining?: number;
};
export type ReturnWriteOffItem = { orderLineId: number; state: "sent" | "failed"; number: string | null; error: string | null };

async function returnLotRequest<T>(path: string, init: { method: "GET" } | { method: "POST"; body: unknown }, read: (body: unknown) => T | null, failure: string):
  Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  try {
    const response = await fetch(new URL(path, origin), {
      method: init.method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(init.method === "GET" ? 8_000 : 20_000),
      headers: { ...(init.method === "POST" ? { "Content-Type": "application/json" } : {}), Authorization: `Bearer ${credential(secret, "returns")}` },
      ...(init.method === "POST" ? { body: JSON.stringify(init.body) } : {}),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, reason: upstream(body?.error, failure) };
    const value = read(body);
    return value === null ? { ok: false, reason: failure } : { ok: true, value };
  } catch { return { ok: false, reason: failure }; }
}

/** Reads, on demand, whether each returned item's lot code is in IMS. Never cached. */
export function readReturnLotCheck(returnId: number) {
  return returnLotRequest(`/api/internal/returns/${returnId}/lot-check`, { method: "GET" },
    body => Array.isArray((body as { items?: unknown })?.items) ? (body as { items: ReturnLotCheck[] }).items : null,
    "IMS could not be checked right now.");
}

/** Opens the IMS Stock Write-Off for a refunded Return's items. Repeating is safe; an IMS refusal comes back as `failed` items. */
export function sendReturnWriteOff(returnId: number, staff: { id: string; name: string }, orderLineIds?: number[]) {
  return returnLotRequest(`/api/internal/returns/${returnId}/ims-write-off`,
    { method: "POST", body: { staffId: staff.id, staffName: staff.name, ...(orderLineIds ? { orderLineIds } : {}) } },
    body => Array.isArray((body as { items?: unknown })?.items) ? (body as { items: ReturnWriteOffItem[] }).items : null,
    "The write-off could not be sent to IMS. Retry it.");
}

/** A Manager's Retry write-off: sends a cancelled Order's company-loss write-offs IMS refused or never got. Repeating is safe. */
export async function sendOrderLossWriteOff(orderId: number, staff: { id: string; name: string }): Promise<{ ok: true; value: LossWriteOffItem[] } | { ok: false; reason: string }> {
  const origin = process.env.CREOMS_STOREFRONT_URL, secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const failure = "The write-off could not be sent to IMS. Retry it.";
  try {
    const response = await fetch(new URL(`/api/internal/orders/${orderId}/ims-write-off`, origin), {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret)}` },
      body: JSON.stringify({ staffId: staff.id, staffName: staff.name }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, reason: upstream(body?.error, failure) };
    return Array.isArray(body?.items) ? { ok: true, value: body.items as LossWriteOffItem[] } : { ok: false, reason: failure };
  } catch { return { ok: false, reason: failure }; }
}

export type RefundWindowResult = { ok: true; endsAt: Date } | { ok: false; reason: string };

/** The storefront extends an Order's Refund window once by 24 hours and keeps the reason. It refuses a second extension. */
export async function extendStorefrontRefundWindow(orderId: number, reason: string, staff: { id: string; name: string }): Promise<RefundWindowResult> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not confirm the extension. Refresh the Return before trying again.";
  try {
    const response = await fetch(new URL(`/api/internal/orders/${orderId}/refund-window/extend`, origin), {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret, "returns")}` },
      body: JSON.stringify({ reason, staffId: staff.id, staffName: staff.name }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, "Storefront refused the extension.") };
    if (body?.orderId !== orderId || typeof body.endsAt !== "string" || !Number.isFinite(Date.parse(body.endsAt))) return { ok: false, reason: uncertain };
    return { ok: true, endsAt: new Date(body.endsAt) };
  } catch { return { ok: false, reason: uncertain }; }
}

export type RefundDestinationChangeResult = { ok: true; changedAt: Date } | { ok: false; reason: string };

/**
 * A Manager's change to a locked Refund destination, after the Customer confirmed the new one and before money is sent.
 * The storefront keeps the destination and records the change; CREOMS never writes the storefront's tables itself. The
 * request carries the full number because the storefront must store it; nothing here is logged or audited unmasked.
 */
export async function changeStorefrontRefundDestination(returnId: number, change: {
  method: string; accountName: string; accountNumber: string; bankName: string | null; reason: string; customerConfirmed: true;
}, staff: { id: string; name: string }): Promise<RefundDestinationChangeResult> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  const uncertain = "Storefront could not confirm the change. Refresh the Return before trying again.";
  try {
    const response = await fetch(new URL(`/api/internal/returns/${returnId}/refund-destination`, origin), {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret, "returns")}` },
      body: JSON.stringify({ ...change, staffId: staff.id, staffName: staff.name }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) return { ok: false, reason: upstream(body?.error, "Storefront refused the change.") };
    if (body?.returnId !== returnId || typeof body.changedAt !== "string" || !Number.isFinite(Date.parse(body.changedAt))) return { ok: false, reason: uncertain };
    return { ok: true, changedAt: new Date(body.changedAt) };
  } catch { return { ok: false, reason: uncertain }; }
}


export type RefundResult = { ok: true; refund: StorefrontRefund } | { ok: false; reason: string };

/**
 * One refund call to the storefront, which holds the Xendit key. Money moves, so it is never retried on its own: the
 * storefront makes the same refund at most once per source, and an unclear answer tells Staff to check before repeating.
 */
async function refundRequest(path: string, body: unknown, resource: "refunds" | "returns" | "orders" = "refunds"): Promise<RefundResult> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return { ok: false, reason: "Storefront is not configured." };
  try {
    const response = await fetch(new URL(path, origin), {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret, resource)}` },
      body: JSON.stringify(body), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000),
    });
    const answer = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, reason: typeof answer?.error === "string" ? answer.error : "The store refused the refund." };
    const refund = parseRefund(answer?.refund);
    return refund ? { ok: true, refund } : { ok: false, reason: "The store did not confirm the refund. Open Transactions before trying again." };
  } catch {
    return { ok: false, reason: "The store did not confirm the refund. Open Transactions and check it before trying again." };
  }
}

/** A Manager refunds a Return: Xendit sends the money; the Return becomes Refunded when Xendit confirms it. */
export function refundStorefrontReturn(returnId: number, input: { staffId: string; staffName: string; deliveryFeeReason?: string }) {
  return refundRequest(`/api/internal/returns/${returnId}/refund`, input, "returns");
}
/** Starts the refund of a paid Order that was cancelled while its refund could not start. */
export function restartOrderRefund(orderId: number, approvedByName: string) {
  return refundRequest(`/api/internal/orders/${orderId}/refund`, { approvedByName });
}
/** Sends again a refund Xendit clearly refused. */
export function retryStorefrontRefund(id: string) {
  return refundRequest(`/api/internal/refunds/${encodeURIComponent(id)}/retry`, {});
}
/** Asks Xendit about a pending refund it has not confirmed; never sends twice. */
export function checkStorefrontRefund(id: string) {
  return refundRequest(`/api/internal/refunds/${encodeURIComponent(id)}/check`, {});
}
/** Pays a refused GCash or Maya refund to an account the Customer gives instead (epic-crms#914); they are emailed the link. */
export function payStorefrontRefundToAccount(id: string) {
  return refundRequest(`/api/internal/refunds/${encodeURIComponent(id)}/payout`, {});
}
/** Marks a refund Refunded after a Manager sent it by hand (2026-12-13): the amount sent, the reference number and the screenshot. */
export function recordStorefrontManualRefund(id: string, input: { amountInCentavos: number; proofFileId: string; reference: string; recordedByName: string }) {
  return refundRequest(`/api/internal/refunds/${encodeURIComponent(id)}/manual`, input);
}

/** Every refund created in [from, to), newest first; null when the store could not be read, so the page says so. */
export async function listStorefrontRefunds(range: { from?: Date; to?: Date } = {}): Promise<StorefrontRefund[] | null> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) return null;
  try {
    const url = new URL("/api/internal/refunds", origin);
    if (range.from) url.searchParams.set("from", range.from.toISOString());
    if (range.to) url.searchParams.set("to", range.to.toISOString());
    const response = await fetch(url, { headers: { Authorization: `Bearer ${credential(secret, "refunds")}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (!response.ok) {
      console.error(`The storefront refunds answered ${response.status}`);
      return null;
    }
    const body = await response.json();
    if (!Array.isArray(body?.refunds)) return null;
    return (body.refunds as unknown[]).flatMap((item) => { const refund = parseRefund(item); return refund ? [refund] : []; });
  } catch (error) {
    console.error("The storefront refunds could not be read", error);
    return null;
  }
}

export type AutoReplyResult =
  | { replied: true; messageId: number; outcome: string; reason?: string }
  | { replied: false; skipped: string };

/**
 * Asks the storefront to answer a Customer's latest Ticket Message with the Order assistant (#881). The storefront
 * enforces its limits and answers each Message at most once, so asking again is safe.
 */
export async function requestAutoReply(input: { ticketId: number; customerMessageId: number; trigger: string; teamBackAt?: string }): Promise<AutoReplyResult> {
  const origin = process.env.CREOMS_STOREFRONT_URL;
  const secret = process.env.CREOMS_SERVICE_SECRET;
  if (!origin || !secret || secret.length < 32) throw new Error("Storefront is not configured.");
  const response = await fetch(new URL("/api/internal/ticket-auto-reply", origin), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential(secret, "ticket-replies")}` },
    body: JSON.stringify(input),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`The storefront refused the auto-reply: ${response.status}`);
  const body = (await response.json()) as AutoReplyResult;
  if (typeof body?.replied !== "boolean") throw new Error("The storefront sent an unexpected auto-reply answer.");
  return body;
}
