-- Run as creoms_writer before deploying No-rider alerts (owner's decision, 2026-12-06). Safe to rerun.
-- Only CREOMS-owned tables change; the storefront's Lalamove bookings stay read-only.
BEGIN;

ALTER TABLE crms.notifications
  DROP CONSTRAINT IF EXISTS notifications_kind_check,
  ADD CONSTRAINT notifications_kind_check
    CHECK (kind IN ('new-customer', 'ticket-new', 'ticket-message', 'ticket-not-fixed', 'ticket-reassigned', 'ticket-escalated', 'ticket-sent-back', 'feedback-low', 'order-delivery-fee', 'order-placed', 'order-free-delivery', 'order-payment-proof', 'order-overdue', 'payment-review', 'payment-review-overdue', 'return-requested', 'delivery-no-rider'));

CREATE TABLE IF NOT EXISTS crms.seen_no_rider (
  booking_id text PRIMARY KEY,
  seen_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crms.no_rider_sync_state (
  singleton    boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  baselined_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
