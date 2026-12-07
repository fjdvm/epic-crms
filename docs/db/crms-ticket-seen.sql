-- #917: when each person last opened or replied to a Ticket, so a new Customer Message emails them once per unread burst.
-- Run as creoms_writer before deploying. Additive and safe to re-run.
create table if not exists crms.ticket_seen (
  ticket_id integer not null,
  user_id text not null,
  seen_at timestamptz not null default now(),
  primary key (ticket_id, user_id)
);
