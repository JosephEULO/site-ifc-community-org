-- Part F of chapters (owner, Dec 13, 2026): four chapter-only features, each behind its own switch (off to start).
-- Additive only: new tables and new columns with defaults.

-- 1. Local production guide (chapter_production_guide): film office and permits, gear rental, labs, locations and venues.
--    Members suggest entries (pending); the chapter's Producers or the Super Admin approve or decline.
--    "area" is free text (a neighbourhood, a street): only signed-in members of the chapter see it.
create table if not exists chapter_guide_entries (
  id text primary key,
  chapter_id text not null references chapters (id) on delete cascade,
  kind text not null check (kind in ('permits', 'gear', 'labs', 'locations')),
  name text not null,
  link text not null default '',
  area text not null default '',
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  suggested_by text references profiles (id) on delete set null,
  created_at text not null,
  decided_by text references profiles (id) on delete set null,
  decided_at text
);
create index if not exists chapter_guide_entries_chapter on chapter_guide_entries (chapter_id, status, kind);

-- 2. Partner venues (chapter_venues): cards the Events Producer (or the Super Admin) keeps, picked when making a chapter event.
create table if not exists chapter_venues (
  id text primary key,
  chapter_id text not null references chapters (id) on delete cascade,
  name text not null,
  address text not null default '',
  kind text not null default '',
  notes text not null default '',
  contact_link text not null default '',
  created_by text references profiles (id) on delete set null,
  created_at text not null,
  updated_at text not null
);
create index if not exists chapter_venues_chapter on chapter_venues (chapter_id, name);

-- 3. Chapter vs chapter challenges (chapter_challenges_vs): the Super Admin marks a challenge inter-chapter. An entry's
--    chapter is set once, when it is first entered, and never moves. The Challenge Producer can withdraw an entry from
--    the chapter's count (or count it again). The leaderboard shows chapters and counts; an entrant's name shows only
--    when they chose so.
alter table challenges add column inter_chapter integer not null default 0 check (inter_chapter in (0, 1));
alter table challenge_entries add column chapter_id text references chapters (id) on delete set null;
alter table challenge_entries add column chapter_counted integer not null default 1 check (chapter_counted in (0, 1));
alter table challenge_entries add column show_on_board integer not null default 0 check (show_on_board in (0, 1));

-- 4. Monthly meetup rhythm (chapter_meetup_rhythm): one rule per chapter ("first Thursday, 19:00, at a venue"). The daily
--    job makes each occurrence as an ordinary event in the chapter's Room, about 30 days ahead. One row per chapter and
--    date: the primary key is what keeps the job from ever making two for the same day.
create table if not exists chapter_meetup_rules (
  chapter_id text primary key references chapters (id) on delete cascade,
  week integer not null check (week in (1, 2, 3, 4, -1)),
  weekday integer not null check (weekday between 0 and 6),
  time text not null,
  title text not null,
  venue_id text references chapter_venues (id) on delete set null,
  location text not null default '',
  active integer not null default 1 check (active in (0, 1)),
  updated_by text references profiles (id) on delete set null,
  updated_at text not null
);
create table if not exists chapter_meetup_occurrences (
  chapter_id text not null references chapters (id) on delete cascade,
  occurs_on text not null,
  event_id text references events (id) on delete set null,
  created_at text not null,
  reminded_at text,
  primary key (chapter_id, occurs_on)
);
