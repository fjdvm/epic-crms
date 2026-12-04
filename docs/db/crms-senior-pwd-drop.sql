-- #883: the online Senior/PWD discount and ID checks are gone; the shop gives the discount only to walk-in customers.
-- Run as creoms_writer on the target database, in one transaction, after the storefront (fjdvm/brenraphaels-ecommerce#437)
-- and CREOMS (#884) are deployed: the storefront read the discount settings until then. No archive (owner decision).
DROP TABLE IF EXISTS crms.senior_pwd_discount_settings;
DROP TABLE IF EXISTS crms.senior_pwd_id_reads;
DROP TABLE IF EXISTS crms.seen_senior_pwd;
DROP TABLE IF EXISTS crms.senior_pwd_sync_state;
DELETE FROM crms.notifications WHERE kind = 'senior-pwd-waiting';
ALTER TABLE crms.notifications DROP COLUMN IF EXISTS verification_id;
ALTER TABLE crms.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE crms.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('new-customer', 'ticket-new', 'ticket-message', 'ticket-not-fixed', 'ticket-reassigned', 'ticket-escalated', 'ticket-sent-back',
                  'feedback-low', 'order-delivery-fee', 'order-placed', 'order-free-delivery', 'order-payment-proof', 'order-overdue',
                  'payment-review', 'payment-review-overdue', 'return-requested'));
