-- Invite-only joining (owner, Dec 18, 2026: every new member is approved by the Super Admin first; "One front door";
-- src/modules/inviteOnlyJoin.js). Switch invite_only_join, a feature of onboarding, off to start. On, only a person the
-- Super Admin invited from the website's sign-up card can make an account. No table changes: the cards already keep
-- each invite (onboarding_signups.status, invite_expires_at).
insert or ignore into community_modules (id, enabled) values ('invite_only_join', 0);
