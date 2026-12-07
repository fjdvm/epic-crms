-- #918: Manager emails. Run as creoms_writer before deploying. Additive and safe to re-run.
BEGIN;
-- One "still waiting" reminder per approval request, never repeated.
ALTER TABLE crms.approval_requests ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
-- scripts/deploy/migrate-manager-emails.mjs marks requests already waiting as reminded the first time, so no backlog is emailed.

-- A Ticket that missed its Service level alerts the Managers holding Tickets.
ALTER TABLE crms.notifications
  DROP CONSTRAINT IF EXISTS notifications_kind_check,
  ADD CONSTRAINT notifications_kind_check
    CHECK (kind IN ('new-customer', 'ticket-new', 'ticket-message', 'ticket-not-fixed', 'ticket-reassigned', 'ticket-escalated', 'ticket-sent-back', 'feedback-low', 'order-delivery-fee', 'order-placed', 'order-free-delivery', 'order-payment-proof', 'order-overdue', 'payment-review', 'payment-review-overdue', 'return-requested', 'delivery-no-rider', 'delivery-failed', 'delivery-fee-paid', 'ticket-sla-missed'));
CREATE TABLE IF NOT EXISTS crms.ticket_sla_sync_state (
  singleton    boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  baselined_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
