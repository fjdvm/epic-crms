-- #921: Unusual activity alerts and emails. Run as creoms_writer before deploying. Additive and safe to re-run.
BEGIN;
-- Adds 'unusual-activity' to whatever kinds the constraint already allows, so it never drops a kind another change added.
DO $$
DECLARE
  definition text := pg_get_constraintdef((select oid from pg_constraint
    where conname = 'notifications_kind_check' and conrelid = 'crms.notifications'::regclass));
BEGIN
  IF definition NOT LIKE '%''unusual-activity''%' THEN
    ALTER TABLE crms.notifications DROP CONSTRAINT notifications_kind_check;
    EXECUTE 'ALTER TABLE crms.notifications ADD CONSTRAINT notifications_kind_check CHECK (kind = ANY (ARRAY['
      || (select string_agg(quote_literal(k), ', ') from (
           select (regexp_matches(definition, '''([a-z-]+)''', 'g'))[1] as k
           union select 'unusual-activity') kinds)
      || ']))';
  END IF;
END $$;
-- The worst numbers alerted per card; a card alerts again only when its numbers get worse. Forgotten when it stops showing.
CREATE TABLE IF NOT EXISTS crms.unusual_activity_alerts (
  alert_key  text PRIMARY KEY,
  module     text NOT NULL,
  numbers    jsonb NOT NULL CHECK (jsonb_typeof(numbers) = 'object'),
  alerted_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
