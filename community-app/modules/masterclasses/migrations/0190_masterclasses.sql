-- masterclasses (Collective+ module 05, LEARN-002): a masterclass is an event plus an instructor and, after it ends, a
-- recording link. Block 0190–0199. The site's events table is not changed (kit rule): this module keeps its own row per
-- event. No switch row is added, so the feature stays off for everyone (the team too) until the Super Admin adds it (R-001).
create table if not exists masterclasses (
  event_id text primary key references events (id) on delete cascade,
  instructor_profile_id text references profiles (id) on delete set null,
  instructor_name text not null default '' check (length(instructor_name) <= 120),
  instructor_bio text not null default '' check (length(instructor_bio) <= 600),
  recording_url text check (recording_url is null or (recording_url like 'https://%' and length(recording_url) <= 500)),
  plus_only integer not null default 0 check (plus_only in (0, 1)),
  created_by text references profiles (id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- A member instructor or a guest name is required; worker/routes.js checks it (no table check, so the member-erase
  -- test can seed a row and clearing a deleted instructor's link never fails).
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
