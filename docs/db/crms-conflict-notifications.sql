-- #922: conflicts and money emails to Managers. Run as creoms_writer before deploying. Additive and safe to re-run.
BEGIN;
ALTER TABLE crms.notifications
  DROP CONSTRAINT IF EXISTS notifications_kind_check,
  ADD CONSTRAINT notifications_kind_check
    CHECK (kind IN ('new-customer', 'ticket-new', 'ticket-message', 'ticket-not-fixed', 'ticket-reassigned', 'ticket-escalated', 'ticket-sent-back', 'feedback-low', 'order-delivery-fee', 'order-placed', 'order-free-delivery', 'order-payment-proof', 'order-overdue', 'payment-review', 'payment-review-overdue', 'return-requested', 'delivery-no-rider', 'delivery-failed', 'delivery-late', 'delivery-fee-paid', 'ticket-sla-missed', 'payment-conflict', 'refund-failed', 'courier-conflict'));
-- One alert per occurrence; the first sync only marks the conflicts already there as seen.
CREATE TABLE IF NOT EXISTS crms.seen_conflict_events (
  event_key text PRIMARY KEY,
  seen_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS crms.conflict_sync_state (
  singleton    boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  baselined_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
