-- Beta points ledger (owner, Dec 2026; docs/beta/BETA-PROGRAM.md). Switch beta_points, a feature of
-- beta_builder_scorecard, off to start. On, the Beta Builder ledger keeps the owner's approved 2027 rules:
--   * testing earns Beta points (confirmed bugs by level, clear steps, duplicates, checked fixes, To test items,
--     finishing a phase, ideas accepted and shipped); community activity and upvotes never count toward them;
--   * multipliers (this phase's device, bug bash weekends, a weekly streak, the release candidate) raise points,
--     never months; only the highest applies;
--   * To test points count up to 20 a day.
-- Every entry keeps its base points, the multiplier used, the device and the phase, so each point can be explained.
insert or ignore into community_modules (id, enabled) values ('beta_points', 0);

-- The ledger gains the new reasons and the multiplier columns. SQLite can't change a check constraint in place, so
-- the table is rebuilt with every existing entry kept as it was. Nothing references builder_points.
-- Retry-safe: a run that stopped after creating builder_points_next (before the rename) leaves it behind; drop it first.
drop table if exists builder_points_next;
create table builder_points_next (
  id text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  source_kind text not null check (source_kind in ('bug', 'idea', 'adjust', 'post', 'comment', 'event', 'to_test', 'fix', 'phase')),
  source_id text,
  reason text not null check (reason in ('bug_confirmed', 'serious', 'first_reporter', 'helpful', 'idea_planned', 'idea_done', 'upvote', 'adjust',
    'post', 'helping', 'best_answer', 'event_going', 'event_attended',
    'bug_minor', 'bug_major', 'bug_critical', 'bug_duplicate', 'idea_accepted', 'idea_shipped',
    'to_test_done', 'to_test_untested', 'fix_checked', 'phase_complete')),
  points integer not null,
  -- The points before any multiplier, and the multiplier used (null when none applied).
  base_points integer,
  boost text check (boost is null or boost in ('phase_focus', 'bug_bash', 'streak', 'release_candidate')),
  boost_factor real,
  device text check (device is null or device in ('desktop', 'tablet', 'mobile')),
  phase_id text,
  note text,
  earned_on text,
  created_by text,
  created_at text not null,
  reversed_at text,
  reversed_by text,
  reverse_note text
);
insert into builder_points_next (id, profile_id, source_kind, source_id, reason, points, note, earned_on, created_by, created_at, reversed_at, reversed_by, reverse_note)
  select id, profile_id, source_kind, source_id, reason, points, note, earned_on, created_by, created_at, reversed_at, reversed_by, reverse_note from builder_points;
drop table builder_points;
alter table builder_points_next rename to builder_points;
create index if not exists builder_points_profile on builder_points (profile_id, created_at);
create index if not exists builder_points_source on builder_points (source_kind, source_id);
create index if not exists builder_points_day on builder_points (profile_id, reason, earned_on);
create unique index if not exists builder_points_once on builder_points (source_kind, source_id, reason)
  where reversed_at is null and reason not in ('upvote', 'adjust');

-- The team's own view of a confirmed bug: how serious it is (it sets the points) and which kind of device it was found
-- on (it decides the phase multiplier). Both optional; the member's own answers are the fallback.
alter table bug_reports add column confirmed_level text check (confirmed_level is null or confirmed_level in ('minor', 'major', 'critical'));
alter table bug_reports add column device_class text check (device_class is null or device_class in ('desktop', 'tablet', 'mobile'));

-- The four testing phases, with the owner's target dates. Dates can slip: a phase moves on only when no serious bug
-- has been open for two weeks, so the Super Admin can change them (audited). Days are UTC dates.
create table if not exists beta_phases (
  id text primary key check (id in ('desktop', 'mobile', 'tablet', 'release_candidate')),
  position integer not null unique,
  device text check (device is null or device in ('desktop', 'tablet', 'mobile')),
  starts_on text not null,
  ends_on text not null,
  updated_by text,
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  check (starts_on <= ends_on)
);
insert or ignore into beta_phases (id, position, device, starts_on, ends_on) values ('desktop', 1, 'desktop', '2027-01-01', '2027-01-31');
insert or ignore into beta_phases (id, position, device, starts_on, ends_on) values ('mobile', 2, 'mobile', '2027-02-01', '2027-03-14');
insert or ignore into beta_phases (id, position, device, starts_on, ends_on) values ('tablet', 3, 'tablet', '2027-03-15', '2027-04-04');
insert or ignore into beta_phases (id, position, device, starts_on, ends_on) values ('release_candidate', 4, null, '2027-04-05', '2027-04-18');

-- Bug bash weekends the team announces: testing inside one earns double points.
create table if not exists beta_bug_bashes (
  id text primary key,
  label text not null default '',
  starts_at text not null,
  ends_at text not null,
  created_by text,
  created_at text not null,
  cancelled_at text,
  cancelled_by text,
  check (starts_at < ends_at)
);
create index if not exists beta_bug_bashes_when on beta_bug_bashes (starts_at);
