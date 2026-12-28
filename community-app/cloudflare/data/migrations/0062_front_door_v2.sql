-- Front door v2 (owner, Dec 18, 2026: "One front door", part 2; src/modules/frontDoorV2.js). Switch front_door_v2, a
-- feature of onboarding, off to start. On, the website's sign-up card brings a photo, a short bio and pronouns: the
-- 10-minute copy (frontSiteSync.js) carries them into the community's card, the Super Admin sees them in Admin, Members,
-- Onboarding, and the claim after joining fills the new member's empty picture, bio and pronouns from them.
-- photo_key is the photo's key in the website's private R2 bucket (ifc-front-signup-photos, bound as FRONT_PHOTOS in
-- production only): signup/<uuid>.jpg. The checks match the website's own limits (bio 160, pronouns 40).
insert or ignore into community_modules (id, enabled) values ('front_door_v2', 0);
alter table onboarding_signups add column photo_key text check (photo_key is null or (length(photo_key) = 47 and photo_key like 'signup/%.jpg'));
alter table onboarding_signups add column bio text check (bio is null or length(bio) <= 160);
alter table onboarding_signups add column pronouns text check (pronouns is null or length(pronouns) <= 40);
