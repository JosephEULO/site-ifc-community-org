-- Chapter elections (switch chapter_elections, off to start; owner, Dec 13, 2026), for chapter leadership (0037).
-- When a role opens, applications stay open 7 days. The Super Admin marks who is ELIGIBLE; nobody else is ever on a
-- ballot. One eligible: they get the role. Two: both are offered co-producing (a role takes 2); if either declines, an
-- election. Three or more: an election, 7 days, for active chapter members with accounts at least 30 days old.
--
-- SECRET BALLOT. A vote writes two unrelated rows: chapter_election_voters says THAT someone voted (no candidate), and
-- chapter_election_tallies adds one to a candidate's count (no voter, no time). Nothing anywhere links a voter to a
-- candidate, so no screen, export or audit line can show who voted for whom.

alter table chapter_role_applications add column opening_id text;
alter table chapter_role_applications add column eligible_at text;
alter table chapter_role_applications add column eligible_by text references profiles (id) on delete set null;

alter table chapter_role_settings add column apply_days integer not null default 7 check (apply_days between 1 and 60);
alter table chapter_role_settings add column vote_days integer not null default 7 check (vote_days between 1 and 60);
alter table chapter_role_settings add column voter_min_age_days integer not null default 30 check (voter_min_age_days between 0 and 365);
alter table chapter_role_settings add column min_votes integer not null default 3 check (min_votes between 1 and 1000);

-- One opening per role being filled: applying, an offer to co-produce, voting, waiting for the Super Admin, done.
create table if not exists chapter_role_openings (
  id text primary key,
  chapter_id text not null references chapters (id) on delete cascade,
  role text not null check (role in ('chapter', 'events', 'outreach', 'challenge')),
  state text not null default 'applying' check (state in ('applying', 'offer', 'voting', 'confirm', 'deciding', 'done')),
  opened_at text not null,
  applications_close_at text not null,
  voting_closes_at text,
  reminded_at text,
  -- After voting closes only: [{ application_id, votes }]. Counts, never voters.
  tallies text check (tallies is null or json_valid(tallies)),
  winner_application text,
  outcome text,
  resolved_at text,
  resolved_by text references profiles (id) on delete set null
);
create unique index if not exists chapter_role_openings_live on chapter_role_openings (chapter_id, role) where state <> 'done';

-- Co-producing offers: before an election (two eligible), after a tie, and to the runner-up.
create table if not exists chapter_role_offers (
  opening_id text not null references chapter_role_openings (id) on delete cascade,
  application_id text not null references chapter_role_applications (id) on delete cascade,
  kind text not null check (kind in ('pre', 'tie', 'runner_up')),
  answer text check (answer is null or answer in ('accepted', 'declined')),
  answered_at text,
  primary key (opening_id, application_id, kind)
);

-- Who has voted: one row per voter and election, so each votes once. No candidate here, and no time.
create table if not exists chapter_election_voters (
  opening_id text not null references chapter_role_openings (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  primary key (opening_id, profile_id)
);
-- The count per candidate. No voter here.
create table if not exists chapter_election_tallies (
  opening_id text not null references chapter_role_openings (id) on delete cascade,
  application_id text not null references chapter_role_applications (id) on delete cascade,
  votes integer not null default 0 check (votes >= 0),
  primary key (opening_id, application_id)
);
