-- ai_moderator (PRIV-001). Which posts and comments were read, so each version is read once. No text and no names: the
-- item's id, when, and what kind of problem was flagged, if any. Rows go after 90 days. Safe to run more than once.
create table if not exists ai_moderator_checks (
  kind text not null check (kind in ('post', 'comment')),
  item_id text not null,
  checked_at text not null,
  flagged integer not null default 0 check (flagged in (0, 1)),
  topics text not null default '',
  primary key (kind, item_id)
);
create index if not exists ai_moderator_checks_at on ai_moderator_checks (checked_at);
