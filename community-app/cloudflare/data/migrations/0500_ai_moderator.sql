-- ai_moderator (PRIV-001). Which posts and comments were read, so each version is read once. No text and no names: the
-- item's id, when, what kind of problem was flagged, if any, and how often the model gave no answer.
-- Rows go after 90 days. Safe to run more than once.
create table if not exists ai_moderator_checks (
  kind text not null check (kind in ('post', 'comment')),
  item_id text not null,
  checked_at text not null,
  flagged integer not null default 0 check (flagged in (0, 1)),
  topics text not null default '',
  tries integer not null default 0,
  primary key (kind, item_id)
);
create index if not exists ai_moderator_checks_at on ai_moderator_checks (checked_at);

-- How many times the model was called on a day (UTC), every try counted, to stay inside the free allowance.
create table if not exists ai_moderator_days (
  day text primary key,
  calls integer not null default 0
);
