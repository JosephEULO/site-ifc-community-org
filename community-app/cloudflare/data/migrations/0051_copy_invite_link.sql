-- The "Copy my invite link" page (switch copy_invite_link; owner, Dec 14, 2026). The member welcome email gets one gold
-- button, "Copy my invite link", pointing at community.theindiefilmcollective.org/copy-link/<code>, because email clients
-- can't run a copy script. That page shows https://theindiefilmcollective.org/r/<code> with Copy and Share buttons. It
-- needs no sign-in: the link is public already. POST /billing/invite-link-check (src/modules/billing.js) says only whether
-- the code is a live invite link; it counts no click and sends nothing about the member. No new tables. The switch starts
-- off; a missing row also reads as off, and off the page is the app's Not found page. Safe to run more than once.
insert or ignore into community_modules (id, enabled) values ('copy_invite_link', 0);
