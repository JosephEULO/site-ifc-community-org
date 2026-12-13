-- Profile banner v2 (switch profile_banner_v2, off to start; owner-approved, Dec 13, 2026). How a member's banner and
-- picture sit in the new banner, which badge it features, and the member's optional title. Additive: every column is
-- nullable, and existing rows keep every value.
--  - Crop and overlay: null means the default (banner zoom 100, left-right 50, up-down 30, overlay 100; picture zoom 100,
--    left-right 50, up-down 50). Only the profile's owner writes them (POST /profile/banner-look); the data service clamps
--    each value into its range before saving, and the checks below hold the same ranges.
--  - Title: saved with the rest of the profile in Edit profile (POST /profile/save).
alter table profiles add column banner_zoom integer check (banner_zoom is null or banner_zoom between 100 and 250);
alter table profiles add column banner_x integer check (banner_x is null or banner_x between 0 and 100);
alter table profiles add column banner_y integer check (banner_y is null or banner_y between 0 and 100);
alter table profiles add column banner_overlay integer check (banner_overlay is null or banner_overlay between 0 and 100);
alter table profiles add column picture_zoom integer check (picture_zoom is null or picture_zoom between 100 and 250);
alter table profiles add column picture_x integer check (picture_x is null or picture_x between 0 and 100);
alter table profiles add column picture_y integer check (picture_y is null or picture_y between 0 and 100);
-- The member's own title for the banner's meta line ("Founder & Community Dir"), optional, plain text, trimmed, at most 40
-- characters (the data service trims and checks it; null when empty). Edited in Edit profile.
alter table profiles add column title text check (title is null or length(title) between 1 and 40);
-- 'ambassador', or one of the badge ids in member_badges; checked against what the member holds when it is saved and
-- again when the profile is read, so a badge they unpin or lose is simply not featured.
alter table profiles add column featured_badge text check (featured_badge is null or length(featured_badge) between 1 and 40);
