-- Account hibernation (owner, Dec 2026: "Inactive accounts will be hibernated, made invisible to the community"). Switch
-- account_hibernation, off to start. A member with no activity for 60 days (INACTIVE_DAYS in src/modules/hibernation.js)
-- is hidden from the directory, people search, profile pages and Top Builders for everyone but staff; nothing is deleted.
-- They are warned (notification and email) 7 days before, and nobody is hibernated without that warning. Signing in
-- again wakes the account. Moderators and the Super Admin are never hibernated; the Super Admin can exempt or wake a
-- member (audited).
insert or ignore into community_modules (id, enabled) values ('account_hibernation', 0);

-- The day each session was last used, so activity is written at most once a day per session (src/actor.js).
alter table sessions add column seen_on text;

create table if not exists member_activity (
  profile_id text primary key references profiles (id) on delete cascade,
  last_active_at text not null,
  warned_at text,
  hibernated_at text,
  exempt integer not null default 0 check (exempt in (0, 1)),
  exempt_by text references profiles (id) on delete set null,
  exempt_reason text,
  updated_at text not null
);
create index if not exists member_activity_hibernated on member_activity (hibernated_at) where hibernated_at is not null;
create index if not exists member_activity_last on member_activity (last_active_at);
