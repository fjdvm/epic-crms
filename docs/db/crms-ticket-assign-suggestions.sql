-- AI-suggested assignee for a Ticket. Run as creoms_writer (owner of crms) before deploying. Additive and safe to re-run.
-- No storefront (ecommerce) change and no new role grant: the table lives in CREOMS's own schema.
-- A Manager asks for a suggestion on demand; nothing changes on the Ticket until they assign it themselves.
BEGIN;

CREATE TABLE IF NOT EXISTS crms.ticket_assign_suggestions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_id integer NOT NULL,
  requested_by_id text NOT NULL,
  requested_by_name text NOT NULL,
  operation_id text NOT NULL,
  -- The model that answered, or 'rule' when no model could and the fixed rule picked instead.
  model text NOT NULL,
  -- Exactly what was sent to the model: the Ticket text and the candidates by letter only, never their names. Empty for the rule.
  sent_text text NOT NULL DEFAULT '',
  suggested_id text NOT NULL,
  suggested_name text NOT NULL,
  suggested_role text NOT NULL CHECK (suggested_role IN ('staff', 'manager')),
  suggested_open integer NOT NULL,
  -- Why this person suits the Ticket, in plain words, and the facts our code counted for them.
  why text NOT NULL,
  facts jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Stays NULL until a Manager assigns the Ticket: 'accepted' to the suggested person, 'changed' to someone else.
  decision text CHECK (decision IN ('accepted', 'changed')),
  applied_id text,
  applied_name text,
  decided_by_name text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (requested_by_id, operation_id)
);
CREATE INDEX IF NOT EXISTS ticket_assign_suggestions_ticket ON crms.ticket_assign_suggestions (ticket_id, created_at DESC);

COMMIT;
