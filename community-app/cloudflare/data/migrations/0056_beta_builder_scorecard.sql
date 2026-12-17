-- Beta Builder scorecard (owner, Dec 2026): members earn points for feedback the team has reviewed (confirmed bugs, ideas
-- the team plans and ships, upvotes on reviewed ideas), reach levels, and earn rewards. Switch beta_builder_scorecard,
-- off to start. Points are a ledger: every entry says whose, what for, how many, who caused it and when, and can be
-- reversed (never deleted). Free membership time is only ever a pending reward the Super Admin approves or declines; it
-- never changes billing by itself.
insert or ignore into community_modules (id, enabled) values ('beta_builder_scorecard', 0);

create table if not exists builder_points (
  id text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  source_kind text not null check (source_kind in ('bug', 'idea', 'adjust')),
  source_id text,
  reason text not null check (reason in ('bug_confirmed', 'serious', 'first_reporter', 'helpful', 'idea_planned', 'idea_done', 'upvote', 'adjust')),
  points integer not null,
  note text,
  created_by text,
  created_at text not null,
  reversed_at text,
  reversed_by text,
  reverse_note text
);
create index if not exists builder_points_profile on builder_points (profile_id, created_at);
create index if not exists builder_points_source on builder_points (source_kind, source_id);
-- One live entry per item and reason (upvotes are one entry per counted vote, so they are left out).
create unique index if not exists builder_points_once on builder_points (source_kind, source_id, reason)
  where reversed_at is null and reason not in ('upvote', 'adjust');

create table if not exists builder_rewards (
  id text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  level text not null check (level in ('beta_tester', 'beta_builder', 'founding_builder')),
  kind text not null check (kind in ('badge', 'perks', 'free_time')),
  detail text not null default '',
  status text not null check (status in ('granted', 'pending', 'approved', 'declined')),
  decided_by text,
  decided_at text,
  decision_note text,
  created_at text not null,
  unique (profile_id, level, kind)
);
create index if not exists builder_rewards_status on builder_rewards (status, created_at);

create table if not exists builder_prefs (
  profile_id text primary key references profiles (id) on delete cascade,
  hide_from_top integer not null default 0 check (hide_from_top in (0, 1)),
  updated_at text not null
);
