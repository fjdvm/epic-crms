-- #924: Staff email copies of in-app alerts. Run as creoms_writer before deploying. Additive and safe to re-run.
-- scripts/deploy/migrate-email-copies.mjs also marks every existing alert as handled the first time, so no old alert is emailed.
create table if not exists crms.email_copy_audiences (
  notification_id bigint primary key references crms.notifications(id) on delete cascade
);
-- One row per alert and recipient. No email address is stored: it is read from the Portal at send time.
create table if not exists crms.email_copies (
  notification_id bigint not null references crms.notifications(id) on delete cascade,
  user_id text not null,
  message_id text not null unique,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  reason text,
  attempts integer not null default 0,
  last_attempt_at timestamptz,
  primary key (notification_id, user_id)
);
create index if not exists email_copies_pending_idx on crms.email_copies (last_attempt_at) where status = 'pending';
-- A person's email mute per category; no row means on.
create table if not exists crms.email_preferences (
  user_id text not null,
  category text not null,
  muted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, category)
);
