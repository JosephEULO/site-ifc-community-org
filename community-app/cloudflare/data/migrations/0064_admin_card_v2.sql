-- The Invitation Management Card redesign (owner, Dec 18, 2026: the plan in docs/modules/README.md, "admin_card_v2").
-- Switch admin_card_v2, a feature of onboarding, off to start; the Worker also reads a MISSING row as off, so deploying
-- the Worker before this migration keeps today's card. On, the Super Admin's request list in Admin, Members, Onboarding
-- becomes the compact list with a side panel (phone: in place), with Archive, Resend one email and Bulk invite.
-- archived_at: when the Super Admin archived the card (null: not archived). Archived cards leave the list's default view
-- and show under the "Archived" filter; unarchiving clears it. Nothing else reads it.
insert or ignore into community_modules (id, enabled) values ('admin_card_v2', 0);
alter table onboarding_signups add column archived_at text;
-- send_claimed_at: the per-card send slot (review M2). Invite, Invite again, Resend and Bulk invite claim it with one
-- conditional update before an email goes out, so two clicks or two Super Admins can't both send within 10 minutes; a
-- send that fails gives the slot back. A Worker deployed before this migration sends as before (no slot).
alter table onboarding_signups add column send_claimed_at text;
