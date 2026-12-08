import type postgres from "postgres";

import { customerNameSql } from "@/lib/deleted-customer";
import { isHiddenPayment } from "./payment-methods";

/** Where the shop's riders pick up (Marigman St., San Roque, Antipolo): the storefront's own store pin. */
export const STORE_PICKUP = { lat: 14.5664468, lng: 121.166757 } as const;

export interface DeliveryDetail {
  id: number;
  status: string;
  fulfillmentMethod: string;
  paymentMethod: string;
  /** What the Customer owes in all: the saved total, otherwise subtotal plus the Delivery fee. */
  total: number;
  customerName: string;
  address: string | null;
  /** The Customer's checkout pin; null for an Order placed before pins were kept. */
  dropOff: { lat: number; lng: number } | null;
  courier: string | null;
  trackingUrl: string | null;
  /** Read only for Staff and Managers. */
  rider: { name: string | null; plate: string | null; phone: string | null } | null;
  packedBy: string | null;
  packedAt: Date | null;
  dispatchedAt: Date | null;
  deliveredAt: Date | null;
  deliveryPhotoFileId: string | null;
  /** The courier's delivery page Staff gave for a manual booking (owner's decision, 2026-12-06); null otherwise. */
  deliveryProofUrl?: string | null;
  cod: { amount: number; at: Date; by: string | null } | null;
  failedOpen: boolean;
  /** The latest booking made in CREOMS, as the shop saved it; Lalamove's live view is read separately. */
  booking: {
    id: string; status: string; shareLink: string | null; price: number; bookedBy: string;
    bookedAt: Date; updatedAt: Date; completedAt: Date | null; podImageUrl: string | null;
    /** When Lalamove ended the booking with no rider and the Order went back to To ship (owner's decision, 2026-12-06). */
    noRiderAt?: Date | null;
  } | null;
}

type Row = {
  id: number; status: string; fulfillment_method: string; payment_method: string; total: number; full_name: string;
  street: string | null; barangay: string | null; city: string | null; province: string | null;
  latitude: string | null; longitude: string | null;
  courier: string | null; courier_tracking_url: string | null; rider_name: string | null; rider_plate: string | null; rider_phone: string | null;
  packed_by_name: string | null; packed_at: string | null; dispatched_at: Date | null; delivered_at: Date | null; delivery_photo_file_id: string | null; delivery_proof_url: string | null;
  cod_amount: number | null; cod_at: Date | null; cod_by: string | null; failed_open: boolean;
  booking_id: string | null; booking_status: string | null; share_link: string | null; booking_price: number | null; booked_by: string | null;
  booked_at: Date | null; booking_updated_at: Date | null; completed_at: string | null; pod_image_url: string | null; no_rider_at: string | null;
};

const coordinate = (value: string | null, limit: number) => {
  if (value === null) return null;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
};

/**
 * One delivery with everything the Delivery page shows: the address and pin, the courier, the rider (only when `withRider`),
 * the times, the proof and the cash, and the shop's saved Lalamove booking. Columns the storefront may not have yet are read
 * through JSON, so an older store simply has none of them. Null when there is no such Order.
 */
export async function loadDelivery(sql: postgres.Sql, orderId: number, withRider: boolean): Promise<DeliveryDetail | null> {
  const [row] = await sql<Row[]>`
    select o.id, o.status, o.fulfillment_method, o.payment_method,
      coalesce(o.total_in_centavos, o.subtotal_in_centavos + coalesce(o.delivery_fee_in_centavos, 0)) as total,
      ${sql.unsafe(customerNameSql("c"))} as full_name,
      a.street, a.barangay, a.city, a.province,
      to_jsonb(a)->>'latitude' as latitude, to_jsonb(a)->>'longitude' as longitude,
      o.courier, o.courier_tracking_url,
      ${withRider ? sql`o.rider_name` : sql`null`} as rider_name,
      ${withRider ? sql`o.rider_plate` : sql`null`} as rider_plate,
      ${withRider ? sql`o.rider_phone` : sql`null`} as rider_phone,
      to_jsonb(o)->>'packed_by_name' as packed_by_name, to_jsonb(o)->>'packed_at' as packed_at,
      (to_jsonb(o)->>'dispatched_at')::timestamptz as dispatched_at, o.delivered_at, o.delivery_photo_file_id, to_jsonb(o)->>'delivery_proof_url' as delivery_proof_url,
      o.cod_collected_amount_in_centavos as cod_amount, o.cod_collected_at as cod_at, o.cod_collected_by_name as cod_by,
      exists (select 1 from public.failed_deliveries f where f.order_id = o.id and f.rebooked_at is null) as failed_open,
      b.id as booking_id, b.status as booking_status, b.share_link, b.price_in_centavos as booking_price, b.booked_by_name as booked_by,
      b.created_at as booked_at, b.updated_at as booking_updated_at,
      to_jsonb(b)->>'completed_at' as completed_at, to_jsonb(b)->>'pod_image_url' as pod_image_url, to_jsonb(b)->>'no_rider_at' as no_rider_at
    from public.orders o
    join public.customers c on c.id = o.customer_id
    left join public.order_delivery_addresses a on a.order_id = o.id
    left join lateral (
      select * from public.order_lalamove_bookings where order_id = o.id order by created_at desc limit 1
    ) b on true
    where o.id = ${orderId}`;
  // A Cash on Delivery Order is hidden while COD_ENABLED is off (on since 2026-12-08): it opens as no such delivery.
  if (!row || isHiddenPayment(row.payment_method)) return null;
  const lat = coordinate(row.latitude, 90);
  const lng = coordinate(row.longitude, 180);
  return {
    id: row.id, status: row.status, fulfillmentMethod: row.fulfillment_method, paymentMethod: row.payment_method, total: row.total,
    customerName: row.full_name,
    address: row.street ? [row.street, row.barangay, row.city, row.province].filter(Boolean).join(", ") : null,
    dropOff: lat !== null && lng !== null ? { lat, lng } : null,
    courier: row.courier, trackingUrl: row.courier_tracking_url,
    rider: withRider && (row.rider_name || row.rider_plate || row.rider_phone) ? { name: row.rider_name, plate: row.rider_plate, phone: row.rider_phone } : null,
    packedBy: row.packed_by_name, packedAt: row.packed_at ? new Date(row.packed_at) : null,
    dispatchedAt: row.dispatched_at, deliveredAt: row.delivered_at, deliveryPhotoFileId: row.delivery_photo_file_id,
    deliveryProofUrl: row.delivery_proof_url?.startsWith("https://") ? row.delivery_proof_url : null,
    cod: row.cod_at && row.cod_amount !== null ? { amount: row.cod_amount, at: row.cod_at, by: row.cod_by } : null,
    failedOpen: row.failed_open,
    booking: row.booking_id && row.booking_status && row.booked_at && row.booking_updated_at ? {
      id: row.booking_id, status: row.booking_status, shareLink: row.share_link, price: row.booking_price ?? 0, bookedBy: row.booked_by ?? "",
      bookedAt: row.booked_at, updatedAt: row.booking_updated_at,
      completedAt: row.completed_at ? new Date(row.completed_at) : null, podImageUrl: row.pod_image_url,
      noRiderAt: row.no_rider_at ? new Date(row.no_rider_at) : null,
    } : null,
  };
}
