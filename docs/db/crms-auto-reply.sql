-- Additive migration (#881). Run as creoms_writer (owner of crms); no storefront writes.
-- AI auto-replies in Conversations while the team is away, and the Auto switch on a Ticket.
BEGIN;
-- Working hours, Philippine time, Sunday first. Every change is a new row, so the row is also the local record of who changed what.
CREATE TABLE IF NOT EXISTS crms.working_hours_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  week jsonb NOT NULL CHECK (jsonb_typeof(week) = 'array' AND jsonb_array_length(week) = 7),
  previous_week jsonb,
  effective_from timestamptz NOT NULL DEFAULT now(),
  changed_by_id text, changed_by_name text
);
-- The storefront's posted hours: Monday to Thursday 9 to 6, Friday and Saturday 9 to 8, closed on Sunday.
INSERT INTO crms.working_hours_changes (week, effective_from)
  SELECT '[{"open":false,"from":"09:00","to":"18:00"},{"open":true,"from":"09:00","to":"18:00"},{"open":true,"from":"09:00","to":"18:00"},{"open":true,"from":"09:00","to":"18:00"},{"open":true,"from":"09:00","to":"18:00"},{"open":true,"from":"09:00","to":"20:00"},{"open":true,"from":"09:00","to":"20:00"}]'::jsonb,
    '1970-01-01T00:00:00Z'
  WHERE NOT EXISTS (SELECT 1 FROM crms.working_hours_changes);
-- Holidays: fetched online (Nager.Date, Philippines) or added by a Manager. A Manager can stop observing a fetched one;
-- a refresh never overwrites a Manager's choice or a manual holiday.
CREATE TABLE IF NOT EXISTS crms.holidays (
  day date PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  source text NOT NULL CHECK (source IN ('online', 'manual')),
  observed boolean NOT NULL DEFAULT true,
  changed_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- The Auto switch on a Ticket: on, the AI answers every new Customer Message there, even during working hours.
CREATE TABLE IF NOT EXISTS crms.ticket_auto_reply (
  ticket_id integer PRIMARY KEY,
  enabled boolean NOT NULL,
  changed_by_id text NOT NULL,
  changed_by_name text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
-- When each Staff member last used CREOMS, written from their own requests (at most once a minute), never on a timer.
CREATE TABLE IF NOT EXISTS crms.staff_activity (
  staff_id text PRIMARY KEY,
  staff_name text NOT NULL,
  last_seen timestamptz NOT NULL
);
-- Each Customer Message CREOMS asked the storefront to answer, so a sweep asks once.
CREATE TABLE IF NOT EXISTS crms.auto_reply_requests (
  customer_message_id integer PRIMARY KEY,
  ticket_id integer NOT NULL,
  trigger text NOT NULL CHECK (trigger IN ('manual', 'off_hours', 'holiday', 'nobody_online', 'no_reply')),
  result text,
  requested_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
