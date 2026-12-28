-- Archived chapters retain membership, settings and their linked Space.
alter table chapters add column archived_at text;
