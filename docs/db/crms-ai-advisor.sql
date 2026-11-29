-- Ask AI (the Advisor in AI insights): one row per answered question. Run as creoms_writer before deployment. Additive and safe to rerun.
-- Kept for review and for the daily cap (40 questions a person a Philippine day, fixed in code). Nothing here changes the shop.
BEGIN;
CREATE TABLE IF NOT EXISTS crms.ai_advisor_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff_id text NOT NULL,
  staff_name text NOT NULL,
  question text NOT NULL,
  -- The read-only look-ups the model asked for: [{ name, input }].
  tools jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(tools) = 'array'),
  answer text NOT NULL,
  model text NOT NULL,
  operation_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_advisor_messages_by_staff ON crms.ai_advisor_messages (staff_id, created_at DESC);
COMMIT;
