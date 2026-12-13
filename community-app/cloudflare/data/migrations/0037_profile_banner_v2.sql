-- Profile banner v2 (switch profile_banner_v2, off to start; owner-approved, Dec 13, 2026). How a member's banner and
-- picture sit in the new banner, and which badge it features. Every column is nullable: null means the default
-- (banner zoom 100, left-right 50, up-down 30, overlay 100; picture zoom 100, left-right 50, up-down 50; no featured
-- badge chosen). Only the profile's owner writes them (POST /profile/banner-look); the data service clamps each value
-- into its range before saving, and the checks below hold the same ranges. Additive: existing rows keep every value.
alter table profiles add column banner_zoom integer check (banner_zoom is null or banner_zoom between 100 and 250);
alter table profiles add column banner_x integer check (banner_x is null or banner_x between 0 and 100);
alter table profiles add column banner_y integer check (banner_y is null or banner_y between 0 and 100);
alter table profiles add column banner_overlay integer check (banner_overlay is null or banner_overlay between 0 and 100);
alter table profiles add column picture_zoom integer check (picture_zoom is null or picture_zoom between 100 and 250);
alter table profiles add column picture_x integer check (picture_x is null or picture_x between 0 and 100);
alter table profiles add column picture_y integer check (picture_y is null or picture_y between 0 and 100);
-- 'ambassador', or one of the badge ids in member_badges; checked against what the member holds when it is saved and
-- again when the profile is read, so a badge they unpin or lose is simply not featured.
alter table profiles add column featured_badge text check (featured_badge is null or length(featured_badge) between 1 and 40);
