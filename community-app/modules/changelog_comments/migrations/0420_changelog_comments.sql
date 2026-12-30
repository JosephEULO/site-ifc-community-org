-- changelog_comments (comments, 👏 and ✓ Works for me on the /changelog; PILOT-CL-001; docs/beta/BETA-PROGRAM.md build
-- step 6). Its own three tables. The switch starts off (a kit switch with no row reads off), so nothing here is read until
-- the Super Admin turns it on.
--
-- A comment is a member's words on one changelog item; the member can turn it into a bug report (bug_report_id). A clap
-- is one 👏 per member and item; a works row is one ✓ Works for me per member and fix. Guests see counts only. Safe to run
-- more than once.
create table if not exists changelog_comments (
  id text primary key,
  item_id text not null references changelog_items (id) on delete cascade,
  author_id text not null references profiles (id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 1000),
  bug_report_id text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_by text,
  deleted_at text
);
create index if not exists changelog_comments_item on changelog_comments (item_id, created_at);
create index if not exists changelog_comments_author on changelog_comments (author_id);

create table if not exists changelog_claps (
  item_id text not null references changelog_items (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (item_id, profile_id)
);
create index if not exists changelog_claps_member on changelog_claps (profile_id);

create table if not exists changelog_works (
  item_id text not null references changelog_items (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (item_id, profile_id)
);
create index if not exists changelog_works_member on changelog_works (profile_id);
