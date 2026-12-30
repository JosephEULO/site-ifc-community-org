-- beta_leaderboard_cheers (Pilot HQ › Leaderboard cheers; PILOT-LB-001; docs/beta/BETA-PROGRAM.md build step 5). Its own
-- table. The switch starts off (a kit switch with no row reads off), so nothing here is read until the Super Admin turns
-- it on.
--
-- A cheer is one member cheering another on the leaderboard: one a day in all (UTC day), never to themselves. Cheers earn
-- no points. Taking back today's cheer deletes it, so the member can cheer someone else. Safe to run more than once.
create table if not exists beta_cheers (
  id text primary key,
  from_id text not null references profiles (id) on delete cascade,
  to_id text not null references profiles (id) on delete cascade,
  cheered_on text not null check (length(cheered_on) = 10),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  check (from_id <> to_id),
  unique (from_id, cheered_on)
);
create index if not exists beta_cheers_to on beta_cheers (to_id, cheered_on);
