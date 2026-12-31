-- member_notice_emails (NOTICE-001; owner, Dec 28, 2026: "add those emails ... we want to engage them"): an email to a
-- member who is away when someone messages them, asks to connect, comments on, answers, mentions or likes something of
-- theirs. Off until the Super Admin turns it on; a missing row reads off (moduleGate.js SEEDED_OFF). Additive only.
insert or ignore into community_modules (id, enabled) values ('member_notice_emails', 0);

-- Each member's own choice (Settings, Notifications): 'all'; 'no_likes', everything but likes; 'off'. Read only while the
-- switch is on. A member who turned the weekly summary email off starts with these off too.
alter table account_settings add column email_notices text not null default 'all' check (email_notices in ('all', 'no_likes', 'off'));
update account_settings set email_notices = 'off' where email_digest = 'off';

-- One row for each email queued: when, and how far it reached (the newest notification it covers, and the time for likes on
-- comments, which have no notification). It keeps the emails apart and never tells a member the same thing twice. No names
-- or words. Rows older than 30 days are deleted.
create table if not exists member_notice_emails (
  id text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  through_id integer not null default 0,
  through_at text not null,
  created_at text not null
);
create index if not exists member_notice_emails_person on member_notice_emails (profile_id, created_at);

-- The job reads the last three days of notifications every ten minutes, and each member's own; there was no index on them.
create index if not exists notifications_created_at on notifications (created_at);
create index if not exists notifications_profile_created_at on notifications (profile_id, created_at);

-- The unsubscribe link in each email: only the token's SHA-256 is kept.
create table if not exists member_notice_unsubscribes (
  token_hash text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  created_at text not null
);
create index if not exists member_notice_unsubscribes_person on member_notice_unsubscribes (profile_id);
