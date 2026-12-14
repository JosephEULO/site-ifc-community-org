-- The warmer invite page (switch invite_page_welcome; owner, Dec 14, 2026): /r/:token shows the inviter's profile photo
-- and "<name> invited you to join them at the Indie Film Collective". The photo (and the inviter's primary role id, for the
-- avatar's role-colour outline) is sent whenever the inviter has a picture, by the visitor card's rule, never for a deleted,
-- trashed or hidden demo profile (src/modules/billing.js, referralClick). No new tables. The switch starts off; a
-- missing row also reads as off. Safe to run more than once.
insert or ignore into community_modules (id, enabled) values ('invite_page_welcome', 0);
