-- media_removals: folders of the media storage that still have to be emptied, one row each, written in the same batch as
-- the deletion they belong to. The files are deleted right after; a row goes only when its folder is empty, and the
-- 10-minute job tries again until it is (src/mediaRemovals.js). started_at is set while the files are being deleted, and
-- cleared when the storage refuses. A new table of its own; nothing existing changes.
-- Safe to run more than once.
create table if not exists media_removals (
  prefix text primary key check (length(prefix) >= 40),
  queued_at text not null,
  tries integer not null default 0,
  started_at text
);
