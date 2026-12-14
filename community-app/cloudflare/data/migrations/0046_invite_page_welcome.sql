-- The warmer invite page (switch invite_page_welcome; owner, Dec 14, 2026): /r/:token shows the inviter's profile photo
-- and "<name> invited you to join them at the Indie Film Collective". The photo is sent only when the inviter has one and
-- their profile is visible to everyone (src/modules/billing.js, referralClick). No new tables. The switch starts off; a
-- missing row also reads as off. Safe to run more than once.
insert or ignore into community_modules (id, enabled) values ('invite_page_welcome', 0);
