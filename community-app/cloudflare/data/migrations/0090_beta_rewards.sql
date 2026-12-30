-- Free months of Collective+ as a testing reward: the rewards engine (owner, Dec 2026; docs/beta/BETA-PROGRAM.md build
-- step 2; src/modules/betaRewards.js). Switch beta_rewards, a feature of beta_points, off to start; a missing row reads
-- as off. On: Beta points reach steps (25, 60, 100 ... points), each step is one free month of the Collective+ option the
-- member chose, pending until the Super Admin approves it. Once approved the months start on their own (owner: "Start on
-- approval"): a Talent or Creator month is a collective_plus_extras row, an Emerging month extends tier_grants. A reward
-- never shortens a longer grant; it extends it. Caps: 18 months for Founding Members, 12 for Pilot Members.
-- Number 0090: 0064 is held by another branch and 0065-0089 are left to the other Wave 0 work.
insert or ignore into community_modules (id, enabled) values ('beta_rewards', 0);

-- builder_rewards gains step levels and a 'reversed' status. SQLite can't change a check constraint in place, so the
-- table is rebuilt with every row kept. Retry-safe: a leftover builder_rewards_next from a stopped run is dropped first.
drop table if exists builder_rewards_next;
create table builder_rewards_next (
  id text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  level text not null check (level in ('beta_tester', 'beta_builder', 'founding_builder', 'every_phase', 'tester_of_phase')
    or level glob 'step_[0-9]*' or level glob 'bonus_[0-9]*'),
  kind text not null check (kind in ('badge', 'perks', 'free_time')),
  detail text not null default '',
  path text check (path is null or path in ('emerging', 'talent', 'creator', 'talent_creator')),
  months integer check (months is null or months between 1 and 12),
  status text not null check (status in ('granted', 'pending', 'approved', 'declined', 'reversed')),
  decided_by text,
  decided_at text,
  decision_note text,
  created_at text not null,
  -- Which steps a reward came from: founding (12 steps, 18 months at most) or pilot (6 steps, 12 at most), the stage
  -- names Pilot HQ uses. Null for the earlier levels.
  track text check (track is null or track in ('founding', 'pilot')),
  reversed_by text,
  reversed_at text,
  reverse_note text,
  unique (profile_id, level, kind)
);
insert into builder_rewards_next (id, profile_id, level, kind, detail, path, months, status, decided_by, decided_at, decision_note, created_at)
  select id, profile_id, level, kind, detail, path, months, status, decided_by, decided_at, decision_note, created_at from builder_rewards;
drop table builder_rewards;
alter table builder_rewards_next rename to builder_rewards;
create index if not exists builder_rewards_status on builder_rewards (status, created_at);

-- The steps themselves are not a table: they live in src/modules/betaRules.js (STEP_POINTS, BASE_STEPS, MONTH_CAPS),
-- the one source Pilot HQ › My scorecard and the /beta page read too (PILOT-HQ-001).

-- What an approved reward wrote, so it can be reversed exactly: an extra (grant_id is the collective_plus_extras id), an
-- Emerging month on tier_grants (grant_id is the member; prior keeps the row as it was), or nothing because a grant with
-- no end already covers it ('covered').
create table if not exists beta_reward_grants (
  id text primary key,
  reward_id text not null references builder_rewards (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  grant_kind text not null check (grant_kind in ('extra', 'tier_grant', 'covered')),
  grant_id text,
  tier text not null check (tier in ('storyteller', 'talent', 'filmmaker')),
  months integer not null,
  starts_at text,
  ends_at text,
  prior text,
  granted_by text,
  granted_at text not null,
  reversed_at text,
  reversed_by text
);
create index if not exists beta_reward_grants_reward on beta_reward_grants (reward_id);
create index if not exists beta_reward_grants_profile on beta_reward_grants (profile_id, grant_kind, reversed_at);
-- One live grant per reward and level: a second approval sent at the same moment fails as a whole and writes nothing.
create unique index if not exists beta_reward_grants_once on beta_reward_grants (reward_id, tier) where reversed_at is null;
