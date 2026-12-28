-- Chapter leadership (switches chapter_roles and chapter_leadership_calls, both off to start; owner, Dec 13, 2026).
-- Four roles per chapter with plain titles the Super Admin can rename: Chapter Producer (the existing chapter coordinator
-- role, chapter_coordinators, not a second one), Events Producer, Outreach Producer, Challenge Producer. Members apply with
-- a short note, their availability and the Chapter Leadership Agreement; only the Super Admin approves or declines.
-- Terms run 6 months with a reminder before they end; up to 2 people per role; anyone can step down in one click.

-- The values the Super Admin can change (one row): titles, the leadership-call thresholds, the term and the co-lead cap.
create table if not exists chapter_role_settings (
  id integer primary key check (id = 1),
  title_chapter text not null default 'Chapter Producer' check (length(trim(title_chapter)) between 2 and 60),
  title_events text not null default 'Events Producer' check (length(trim(title_events)) between 2 and 60),
  title_outreach text not null default 'Outreach Producer' check (length(trim(title_outreach)) between 2 and 60),
  title_challenge text not null default 'Challenge Producer' check (length(trim(title_challenge)) between 2 and 60),
  call_producer_at integer not null default 15 check (call_producer_at between 1 and 100000),
  call_others_at integer not null default 30 check (call_others_at between 1 and 100000),
  term_months integer not null default 6 check (term_months between 1 and 36),
  per_role integer not null default 2 check (per_role between 1 and 5),
  remind_days integer not null default 30 check (remind_days between 1 and 180),
  updated_at text,
  updated_by text references profiles (id) on delete set null
);
insert or ignore into chapter_role_settings (id) values (1);

create table if not exists chapter_role_applications (
  id text primary key,
  chapter_id text not null references chapters (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  role text not null check (role in ('chapter', 'events', 'outreach', 'challenge')),
  why text not null check (length(why) between 10 and 600),
  availability text not null check (length(availability) between 2 and 200),
  agreement text not null,
  agreed_at text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at text,
  decided_by text references profiles (id) on delete set null
);
create unique index if not exists chapter_role_applications_one_pending on chapter_role_applications (chapter_id, profile_id, role) where status = 'pending';
create index if not exists chapter_role_applications_queue on chapter_role_applications (status, created_at);

-- Terms. For the Chapter Producer the holder is also in chapter_coordinators (that is the role); this row is its term.
create table if not exists chapter_roles (
  id text primary key,
  chapter_id text not null references chapters (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  role text not null check (role in ('chapter', 'events', 'outreach', 'challenge')),
  started_at text not null,
  ends_at text not null,
  reminded_at text,
  ended_at text,
  ended_reason text check (ended_reason is null or ended_reason in ('stepped_down', 'expired', 'removed')),
  granted_by text references profiles (id) on delete set null
);
create unique index if not exists chapter_roles_one_live on chapter_roles (chapter_id, profile_id, role) where ended_at is null;

-- Leadership calls: one row per chapter and threshold once members were told, so a chapter that dips below a threshold and
-- comes back is never announced twice.
create table if not exists chapter_role_calls (
  chapter_id text not null references chapters (id) on delete cascade,
  tier text not null check (tier in ('producer', 'others')),
  notified_at text not null,
  primary key (chapter_id, tier)
);
