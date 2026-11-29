-- Ask AI: a question takes its place in the day's 40 before the answer starts, so parallel requests can't pass the cap.
-- Run as creoms_writer after crms-ai-advisor.sql, before deployment. Additive and safe to rerun; existing rows stay "answered".
BEGIN;
ALTER TABLE crms.ai_advisor_messages ALTER COLUMN answer DROP NOT NULL;
ALTER TABLE crms.ai_advisor_messages ALTER COLUMN model DROP NOT NULL;
-- pending: being answered (counts toward the cap); answered: kept with its answer. A failed answer's row is deleted.
ALTER TABLE crms.ai_advisor_messages ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'answered';
DO $$ BEGIN
  ALTER TABLE crms.ai_advisor_messages ADD CONSTRAINT ai_advisor_messages_status CHECK (status IN ('pending', 'answered'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMIT;
