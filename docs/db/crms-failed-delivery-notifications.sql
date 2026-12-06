-- Run as creoms_writer before deploying failed-delivery alerts (owner's decision, 2026-12-06). Safe to rerun.
-- Only CREOMS-owned tables change; the storefront's failed deliveries and redelivery fees stay read-only.
BEGIN;

ALTER TABLE crms.notifications
  DROP CONSTRAINT IF EXISTS notifications_kind_check,
  ADD CONSTRAINT notifications_kind_check
    CHECK (kind IN ('new-customer', 'ticket-new', 'ticket-message', 'ticket-not-fixed', 'ticket-reassigned', 'ticket-escalated', 'ticket-sent-back', 'feedback-low', 'order-delivery-fee', 'order-placed', 'order-free-delivery', 'order-payment-proof', 'order-overdue', 'payment-review', 'payment-review-overdue', 'return-requested', 'delivery-no-rider', 'delivery-failed', 'delivery-fee-paid'));

-- One row per Lalamove-reported failed delivery (its id) or paid redelivery fee ('fee:' and its id).
-- emailed_at: every team email accepted; ticket_done_at: the failure's Ticket opened (or none needed). Until then each sync retries.
CREATE TABLE IF NOT EXISTS crms.seen_delivery_events (
  event_id       text PRIMARY KEY,
  seen_at        timestamptz NOT NULL DEFAULT now(),
  emailed_at     timestamptz,
  ticket_done_at timestamptz,
  ticket_id      integer
);

CREATE TABLE IF NOT EXISTS crms.failed_delivery_sync_state (
  singleton    boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  baselined_at timestamptz NOT NULL DEFAULT now()
);
-- Started here, not by the first sync: Lalamove failures and redelivery fees are new with this change, so none may be skipped.
INSERT INTO crms.failed_delivery_sync_state DEFAULT VALUES ON CONFLICT DO NOTHING;

COMMIT;
