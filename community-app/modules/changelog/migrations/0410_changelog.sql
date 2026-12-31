-- changelog (the public /changelog; PILOT-CL-001; docs/beta/BETA-PROGRAM.md build step 6). Its own three tables. The
-- switch starts off (a kit switch with no row reads off), so nothing here is read until the Super Admin turns it on.
--
-- An item is one fix, feature or improvement the team shipped, written by the Super Admin and shown once published. Its
-- links name the bug reports and ideas it came from: their reporters and authors are credited by name unless they turned
-- public credit off (changelog_prefs; credit is opt-out). Safe to run more than once.
create table if not exists changelog_items (
  id text primary key,
  kind text not null check (kind in ('fix', 'feature', 'improvement')),
  title text not null check (length(trim(title)) between 1 and 120),
  body text not null default '' check (length(body) <= 2000),
  shipped_on text not null check (length(shipped_on) = 10),
  created_by text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by text,
  updated_at text,
  published_by text,
  published_at text,
  retired_by text,
  retired_at text
);
create index if not exists changelog_items_shipped on changelog_items (shipped_on, created_at);

create table if not exists changelog_links (
  item_id text not null references changelog_items (id) on delete cascade,
  source_kind text not null check (source_kind in ('bug', 'idea')),
  source_id text not null,
  primary key (item_id, source_kind, source_id)
);
create index if not exists changelog_links_source on changelog_links (source_kind, source_id);

create table if not exists changelog_prefs (
  profile_id text primary key references profiles (id) on delete cascade,
  hide_credit integer not null default 0 check (hide_credit in (0, 1)),
  updated_at text not null
);
