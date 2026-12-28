-- Who starts, or finishes, at the main site (owner, Dec 25, 2026; src/modules/signinFrontSite.js). Two switches, features of
-- onboarding, off to start: signin_to_front_site (someone who isn't a member starts the main site's sign-up) and
-- finish_signup_first (someone invited finishes that sign-up before they join). No table changes.
insert or ignore into community_modules (id, enabled) values ('signin_to_front_site', 0);
insert or ignore into community_modules (id, enabled) values ('finish_signup_first', 0);
