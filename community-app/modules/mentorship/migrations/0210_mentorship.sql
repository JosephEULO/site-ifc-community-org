-- mentorship (Collective+ module 06, LEARN-003): mentors, requests, pairings, each pairing's thread and reports. Block
-- 0210–0219. Only this module's own tables; no switch row is added, so it stays off for everyone (the team too) until
-- the Super Admin adds it (R-001). A member can't be their own mentor: worker/routes.js refuses it (no table check, so the
-- member-erase test can seed rows).
create table if not exists mentor_profiles (
  profile_id text primary key references profiles (id) on delete cascade,
  topics text not null default '[]' check (json_valid(topics) and json_type(topics) = 'array'),
  roles text not null default '[]' check (json_valid(roles) and json_type(roles) = 'array'),
  bio text not null default '' check (length(bio) <= 800),
  capacity integer not null default 2 check (capacity between 1 and 10),
  -- pending: waiting for the team; approved: listed; paused: the mentor stepped back; removed: the team took them off.
  status text not null default 'pending' check (status in ('pending', 'approved', 'paused', 'removed')),
  reviewed_by text references profiles (id) on delete set null,
  reviewed_at text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists mentor_profiles_status on mentor_profiles (status);

create table if not exists mentorship_requests (
  id text primary key default (lower(hex(randomblob(8)))),
  mentee_id text not null references profiles (id) on delete cascade,
  mentor_id text not null references profiles (id) on delete cascade,
  note text not null check (length(trim(note)) between 1 and 600),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at text
);
create unique index if not exists mentorship_requests_one_pending on mentorship_requests (mentee_id, mentor_id) where status = 'pending';
create index if not exists mentorship_requests_mentor on mentorship_requests (mentor_id, status);

create table if not exists mentorships (
  id text primary key default (lower(hex(randomblob(8)))),
  request_id text references mentorship_requests (id) on delete set null,
  mentor_id text not null references profiles (id) on delete cascade,
  mentee_id text not null references profiles (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'ended')),
  checkin_every_days integer not null default 14 check (checkin_every_days between 7 and 60),
  last_checkin_at text,
  started_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ended_at text,
  ended_by text references profiles (id) on delete set null,
  end_reason text not null default '' check (length(end_reason) <= 300)
);
create unique index if not exists mentorships_one_active on mentorships (mentor_id, mentee_id) where status = 'active';
create index if not exists mentorships_mentee on mentorships (mentee_id, status);

create table if not exists mentorship_messages (
  id text primary key default (lower(hex(randomblob(8)))),
  mentorship_id text not null references mentorships (id) on delete cascade,
  author_id text references profiles (id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  hidden_at text
);
create index if not exists mentorship_messages_thread on mentorship_messages (mentorship_id, created_at);

create table if not exists mentorship_reports (
  id text primary key default (lower(hex(randomblob(8)))),
  mentorship_id text not null references mentorships (id) on delete cascade,
  reporter_id text references profiles (id) on delete set null,
  reason text not null check (length(trim(reason)) between 1 and 600),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_by text references profiles (id) on delete set null,
  resolved_at text
);
create index if not exists mentorship_reports_open on mentorship_reports (status);
