-- Collective Fellow badges (switch collective_fellow; src/modules/badges.js). An effort badge, Usher, for 10 people
-- "Invited" (invite_requests crediting the member), and Collective Fellow I, II, III and IV for 5, 10, 20 and 50 people who
-- "Became members" (referrals). Levels are kept once earned. Needs Badges on too. The switch starts off; a missing row
-- also reads as off: while it's off nobody earns these and nobody sees them. member_badges takes any badge name, so no
-- table changes.
insert or ignore into community_modules (id, enabled) values ('collective_fellow', 0);
