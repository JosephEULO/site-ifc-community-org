-- Who starts, or finishes, at the main site (owner, Dec 25, 2026; src/modules/signinFrontSite.js). Three switches, features
-- of onboarding, off to start: signin_to_front_site (someone who isn't a member starts the main site's sign-up),
-- finish_signup_first (someone invited finishes that sign-up before they join) and approve_after_signup (the Super Admin
-- approves them once it is finished, photo included; src/modules/signupApproval.js).
insert or ignore into community_modules (id, enabled) values ('signin_to_front_site', 0);
insert or ignore into community_modules (id, enabled) values ('finish_signup_first', 0);
insert or ignore into community_modules (id, enabled) values ('approve_after_signup', 0);

-- approve_after_signup: when the finished sign-up was put to the Super Admins, and when and by whom it was approved.
alter table onboarding_signups add column approval_asked_at text;
alter table onboarding_signups add column approved_at text;
alter table onboarding_signups add column approved_by text references profiles (id) on delete set null;
