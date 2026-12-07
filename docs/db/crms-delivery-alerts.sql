-- #920: Lalamove late and failed delivery alerts. Run as creoms_writer before deploying. Additive and safe to re-run.
-- No storefront tables or grants change: CREOMS reads public.order_lalamove_bookings as before (late_at, late_reason are
-- new columns from the storefront's migration 0087).
BEGIN;
-- A late delivery alerts the team (Fulfilment, and Managers with Orders), and is emailed through the Staff email foundation.
ALTER TABLE crms.notifications
  DROP CONSTRAINT IF EXISTS notifications_kind_check,
  ADD CONSTRAINT notifications_kind_check
    CHECK (kind IN ('new-customer', 'ticket-new', 'ticket-message', 'ticket-not-fixed', 'ticket-reassigned', 'ticket-escalated', 'ticket-sent-back', 'feedback-low', 'order-delivery-fee', 'order-placed', 'order-free-delivery', 'order-payment-proof', 'order-overdue', 'payment-review', 'payment-review-overdue', 'return-requested', 'delivery-no-rider', 'delivery-failed', 'delivery-late', 'delivery-fee-paid', 'ticket-sla-missed'));
-- Each late delivery alerts once. A booking that ended before pickup keeps using crms.seen_no_rider.
CREATE TABLE IF NOT EXISTS crms.seen_delivery_late (
  booking_id text PRIMARY KEY,
  seen_at    timestamptz NOT NULL DEFAULT now()
);
COMMIT;
