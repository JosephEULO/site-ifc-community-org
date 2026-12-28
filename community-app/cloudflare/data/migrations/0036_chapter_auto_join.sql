-- Chapter auto-join (switch chapter_auto_join, off to start; owner, Dec 13, 2026). When a member sets their own place
-- (and when they finish sign-up), the data service places them in the most local live chapter whose areas match: city,
-- then state or region, then country. An open chapter is joined; a closed one is kept as a suggestion until it opens.
-- One row per member and chapter, ever: a member who leaves a chapter they were placed in isn't put back. Members who
-- hide their location are never placed. No backfill: existing members are only counted by a read-only dry run.
create table if not exists chapter_placements (
  profile_id text not null references profiles (id) on delete cascade,
  chapter_id text not null references chapters (id) on delete cascade,
  kind text not null check (kind in ('joined', 'suggested')),
  placed_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  dismissed_at text,
  primary key (profile_id, chapter_id)
);
create index if not exists chapter_placements_recent on chapter_placements (profile_id, placed_at);
