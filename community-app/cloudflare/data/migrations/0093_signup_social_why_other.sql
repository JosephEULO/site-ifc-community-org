-- KC-008 (owner's final sign-up mockups, Dec 21, 2026): the sign-up card's social profile and the "why joining" Other
-- answer, so the Super Admin can see and edit them in Admin, Members, Onboarding (signup_card_edit). No new switch: the
-- columns are read and edited under the existing onboarding, front_door_v2 and signup_card_edit switches.
--   social_platform  one of the website's platform choices (Instagram, TikTok, YouTube, Vimeo, LinkedIn, X, Facebook, Other)
--   social_url       the profile's address; https only, at most 300 characters
--   why_other        the "Other (optional)" reason, at most 200 characters; an older card's free-text reason is kept here
-- The 10-minute copy from the website (frontSiteSync.js) fills them once the website's own table has the same columns.
alter table onboarding_signups add column social_platform text check (social_platform is null or social_platform in
  ('instagram', 'tiktok', 'youtube', 'vimeo', 'linkedin', 'x', 'facebook', 'other'));
alter table onboarding_signups add column social_url text check (social_url is null or (length(social_url) <= 300 and social_url like 'https://%'));
alter table onboarding_signups add column why_other text check (why_other is null or length(why_other) <= 200);
