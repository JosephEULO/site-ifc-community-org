-- Chapter hubs (Joey, Dec 13, 2026): a statewide chapter (New Jersey) lists the local chapters under it (Newark, Elizabeth).
-- One level only: a hub has no parent, and a chapter with chapters under it can't be put under another. The data service
-- checks both (src/modules/chapters.js, setParent); this column only links. Membership is unchanged: areas may overlap,
-- and a member can belong to the hub and a local chapter. Switch chapter_hubs (under chapters) hides the hub sections and
-- "Part of" links while off; the links stay stored.
alter table chapters add column parent_id text references chapters (id) on delete set null;
create index if not exists chapters_parent on chapters (parent_id) where parent_id is not null;
