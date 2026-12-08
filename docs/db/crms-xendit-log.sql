-- The shop's own copy of Xendit's transaction list and balance (owner's decision, 2026-12-08). The Transactions page
-- reads this, never Xendit; a Manager's "Sync with Xendit" fills it. Run as creoms_writer. Additive and safe to re-run.
BEGIN;
CREATE TABLE IF NOT EXISTS crms.xendit_transactions (
  id                 text PRIMARY KEY,
  type               text NOT NULL,
  status             text NOT NULL,
  amount_in_centavos bigint NOT NULL CHECK (amount_in_centavos BETWEEN -9007199254740991 AND 9007199254740991),
  channel_code       text,
  channel_category   text,
  reference_id       text,
  created_at         timestamptz NOT NULL,
  synced_at          timestamptz NOT NULL DEFAULT now(),
  synced_by_name     text NOT NULL
);
CREATE INDEX IF NOT EXISTS xendit_transactions_created ON crms.xendit_transactions (created_at DESC);
-- The balance and who last synced, as of that sync.
CREATE TABLE IF NOT EXISTS crms.xendit_sync (
  singleton          boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  balance_in_centavos bigint NOT NULL CHECK (balance_in_centavos BETWEEN -9007199254740991 AND 9007199254740991),
  test_mode          boolean NOT NULL,
  truncated          boolean NOT NULL,
  synced_at          timestamptz NOT NULL,
  synced_by_id       text NOT NULL,
  synced_by_name     text NOT NULL
);
-- When Xendit's transaction lines were last listed (2026-12-08): a sync can save the balance alone when Xendit's
-- list fails, so the balance's time (synced_at) and the lines' time are kept apart. Null until a list succeeds.
ALTER TABLE crms.xendit_sync ADD COLUMN IF NOT EXISTS lines_synced_at timestamptz;
COMMIT;
