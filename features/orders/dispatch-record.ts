/** The courier booking recorded when a Delivery Order is dispatched. Rules shared by the form and the server action. */

export const COURIERS = ["Lalamove", "Grab", "J&T Express"] as const;
export type CourierName = (typeof COURIERS)[number];

export const LINK_MAX = 2048;

/**
 * When the Customer should receive the Order, set in the dispatch dialog (owner's decision, 2026-12-13) and shown on the
 * storefront's Delivery and My orders pages. Staff type Philippine time; it is sent with the +08:00 offset.
 */
export const EXPECTED_DELIVERY_MAX_DAYS = 30;
export const EXPECTED_DELIVERY_REQUIRED_REASON = "Enter when the Customer will receive the Order.";
export const EXPECTED_DELIVERY_REASON = `The expected delivery must be from now up to ${EXPECTED_DELIVERY_MAX_DAYS} days ahead.`;
const LOCAL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** A `datetime-local` value read as Philippine time, as an ISO time with +08:00; null when it is not a time. */
export function expectedDeliveryIso(local: string): string | null {
  const match = LOCAL_TIME.exec(local.trim());
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00+08:00`;
  return Number.isNaN(new Date(iso).getTime()) ? null : iso;
}

/** Null when the expected delivery is fine; otherwise what to tell Staff. Up to an hour past is allowed for a late entry. */
export function expectedDeliveryProblem(local: string | undefined, now = Date.now()): string | null {
  if (!(local ?? "").trim()) return EXPECTED_DELIVERY_REQUIRED_REASON;
  const iso = expectedDeliveryIso(local ?? "");
  if (!iso) return EXPECTED_DELIVERY_REQUIRED_REASON;
  const at = new Date(iso).getTime();
  return at >= now - 3_600_000 && at <= now + EXPECTED_DELIVERY_MAX_DAYS * 86_400_000 ? null : EXPECTED_DELIVERY_REASON;
}

/** Now in Philippine time as a `datetime-local` value, for the box's lower bound. */
export function manilaLocalNow(now = Date.now()): string {
  return new Date(now + 8 * 3_600_000).toISOString().slice(0, 16);
}
/** The storefront's rider rules, so a bad value is caught on the form instead of being refused after saving. */
export const RIDER_NAME_MAX = 120;
export const RIDER_PLATE_MAX = 16;
export const RIDER_NAME_REASON = `Rider name can only contain letters, spaces, hyphens, apostrophes and periods (up to ${RIDER_NAME_MAX}).`;
export const RIDER_PLATE_REASON = `Plate number can only contain letters, digits, spaces and hyphens (up to ${RIDER_PLATE_MAX}).`;
export const RIDER_PHONE_REASON = "Enter an 11-digit mobile number starting with 09, like 0917 123 4567.";
/** A Philippine mobile number is 11 digits: 09XXXXXXXXX. */
export const RIDER_PHONE_DIGITS = 11;
export const LINK_REQUIRED_REASON = "Paste the booking's share link.";
export const RIDER_NAME_REQUIRED_REASON = "Enter the rider's name.";
export const RIDER_PHONE_REQUIRED_REASON = "Enter the rider's contact number.";
export const RIDER_PLATE_REQUIRED_REASON = "Enter the rider's plate number.";
const NAME_PATTERN = /^[\p{L}\p{M}\s'.-]+$/u;
const PLATE_PATTERN = /^[A-Za-z0-9 -]+$/;
const PHONE_PATTERN = /^(\+?63|0)9\d{9}$/;
/** What the storefront stores for a phone number: separators removed. */
const phoneDigits = (value: string) => value.replace(/[\s().-]/g, "");

/**
 * What the Rider contact box keeps as Staff type or paste: digits only, a +63 / 63 country code turned into the 0 it
 * stands for, and never more than 11 digits.
 */
export function riderPhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const local = digits.startsWith("63") ? `0${digits.slice(2)}` : digits;
  return local.slice(0, RIDER_PHONE_DIGITS);
}

/** What the Rider name box keeps as Staff type or paste: only the letters, spaces, hyphens, apostrophes and periods a name may have. */
export function riderNameInput(raw: string): string {
  return raw.replace(/[^\p{L}\p{M}\s'.-]/gu, "").slice(0, RIDER_NAME_MAX);
}

/** Null when the rider detail is fine; otherwise what to tell Staff. Every rider detail is required. */
export function riderProblem(field: "name" | "plate" | "phone", value: string | undefined): string | null {
  const text = (value ?? "").trim();
  if (!text) return field === "name" ? RIDER_NAME_REQUIRED_REASON : field === "plate" ? RIDER_PLATE_REQUIRED_REASON : RIDER_PHONE_REQUIRED_REASON;
  if (field === "name") return text.length <= RIDER_NAME_MAX && NAME_PATTERN.test(text) ? null : RIDER_NAME_REASON;
  if (field === "plate") return text.length <= RIDER_PLATE_MAX && PLATE_PATTERN.test(text) ? null : RIDER_PLATE_REASON;
  return PHONE_PATTERN.test(phoneDigits(text)) ? null : RIDER_PHONE_REASON;
}
export const LINK_REASON = `Enter the booking's share link as a web address starting with https:// (up to ${LINK_MAX} characters).`;

/** What Staff typed for the booking. The courier, link and every rider detail are required. */
export interface CourierInput {
  courier: string; trackingUrl?: string; riderName?: string; riderPlate?: string; riderPhone?: string;
  /** Philippine time as typed in the dispatch dialog (`YYYY-MM-DDTHH:mm`); required to dispatch, never sent by a later edit. */
  expectedDelivery?: string;
}

/** One Order's booking as stored; the rider is `null` for viewers who may not see it. */
export interface DispatchRecord {
  courier: CourierName;
  trackingUrl: string | null;
  rider: { name: string | null; plate: string | null; phone: string | null } | null;
}

/** Null when the link is fine (an empty one is fine); otherwise what to tell Staff. */
export function linkProblem(value: string | undefined): string | null {
  const text = (value ?? "").trim();
  if (!text) return null;
  if (text.length > LINK_MAX || /\s/.test(text)) return LINK_REASON;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return LINK_REASON;
  } catch { return LINK_REASON; }
  return null;
}

/** Null when the booking's share link is fine; otherwise what to tell Staff. Unlike `linkProblem`, an empty link is refused. */
export function bookingLinkProblem(value: string | undefined): string | null {
  return (value ?? "").trim() ? linkProblem(value) : LINK_REQUIRED_REASON;
}

export type BookingCheck =
  | { ok: true; booking: { name: CourierName; trackingUrl: string; riderName: string; riderPlate: string; riderPhone: string } }
  | { ok: false; reason: string };

/** Courier, https link and every rider detail are required. Rider details are trimmed and length-limited. */
export function checkBooking(input: CourierInput | undefined): BookingCheck {
  const name = COURIERS.find(courier => courier === input?.courier);
  if (!name) return { ok: false, reason: "Choose Lalamove or Grab." };
  const problem = bookingLinkProblem(input?.trackingUrl) ?? riderProblem("name", input?.riderName)
    ?? riderProblem("phone", input?.riderPhone) ?? riderProblem("plate", input?.riderPlate);
  if (problem) return { ok: false, reason: problem };
  const text = (value: string | undefined) => (value ?? "").trim();
  return { ok: true, booking: {
    name, trackingUrl: new URL(text(input?.trackingUrl)).href,
    riderName: text(input?.riderName), riderPlate: text(input?.riderPlate), riderPhone: phoneDigits(text(input?.riderPhone)),
  } };
}
