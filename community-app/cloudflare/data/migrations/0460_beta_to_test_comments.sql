-- beta_to_test_comments (Pilot HQ › To test comments; PILOT-HQ-002; docs/beta/BETA-PROGRAM.md "To test": "a comment
-- thread on each"). Its own table. The switch beta_to_test_comments starts off (a kit switch with no row reads off), so
-- nothing here is read until the Super Admin turns it on. Comments earn no points. Safe to run more than once.
create table if not exists beta_to_test_comments (
  id text primary key,
  item_id text not null references beta_to_test_items (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at text not null,
  -- Taken down by its writer, a Moderator or the Super Admin: the row stays for the record, the thread no longer shows it.
  removed_at text,
  removed_by text
);
create index if not exists beta_to_test_comments_item on beta_to_test_comments (item_id, created_at);
create index if not exists beta_to_test_comments_member on beta_to_test_comments (profile_id, created_at);
