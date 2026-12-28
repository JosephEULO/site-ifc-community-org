-- Listing archive (Joey, Nov 28, 2026: "Build it"). 90 days after a casting call or job closes (or a job is filled),
-- the daily job archives it: hidden from browsing, still seen by its owner, by anyone who saved it and by the team.
-- Deleting stays a choice the owner or the Super Admin makes (which also takes it out of Saved, by the foreign keys).
-- The switch starts off (the Worker also reads a missing row as off).
alter table casting_calls add column closed_at text;
alter table casting_calls add column archived_at text;
alter table jobs add column closed_at text;
alter table jobs add column archived_at text;

-- Listings already closed: their last change is the best date we have for when they closed.
update casting_calls set closed_at = updated_at where status <> 'open' and closed_at is null;
update jobs set closed_at = updated_at where status <> 'open' and closed_at is null;

create index if not exists casting_calls_closed_at on casting_calls (closed_at) where archived_at is null;
create index if not exists jobs_closed_at on jobs (closed_at) where archived_at is null;

insert or ignore into community_modules (id, enabled) values ('listing_archive', 0);
