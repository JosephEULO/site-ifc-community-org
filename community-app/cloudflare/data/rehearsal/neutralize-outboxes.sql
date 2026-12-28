-- DEV-PROD-001 Phase 2 (rehearsal): run ONCE on ifc-community-rehearsal, right after the staging backup is loaded and
-- BEFORE any Worker touches it. Never on staging or production.
-- Run by .github/workflows/prepare-d1-rehearsal.yml (scripts/backup/d1-prepare-rehearsal.sh): neutralize-outboxes.sql,
-- then synthetic-testers.sql. By hand: wrangler d1 execute ifc-community-rehearsal --remote --file <this file>
-- Nothing is deleted, so counts still match staging; every message that was waiting to go out is marked as not going.
-- The rehearsal Worker sends nothing anyway (OUTBOUND "off"), but a copy must never hold a queue that a later key
-- could send to real members. Statuses are the ones the senders already use (src/modules/senders.js, outreach.js,
-- guides.js), so the Admin screens read them normally.

-- Emails waiting (queued, or retrying after a failure): sign-in-unrelated notices, invites, digests, health alerts.
update email_outbox set status = 'cancelled', last_error = 'Rehearsal copy: never sent.'
  where status not in ('sent', 'cancelled', 'failed');
-- Phone and browser pushes waiting or being sent.
update push_outbox set status = 'skipped', last_error = 'Rehearsal copy: never sent.'
  where status not in ('sent', 'skipped', 'failed');
-- Newsletter emails waiting or being sent, and any issue still sending.
update newsletter_deliveries set status = 'skipped', last_error = 'Rehearsal copy: never sent.'
  where status not in ('sent', 'skipped', 'failed');
update newsletter_issues set status = 'cancelled' where status = 'sending';
-- AI guide jobs waiting or in progress (they would send member content to an AI provider).
update guide_jobs set status = 'skipped', last_error = 'Rehearsal copy: never run.'
  where status in ('queued', 'working');
-- Sign-in material copied from staging: sessions, hand-off codes and emailed codes. Members sign in on the rehearsal
-- only as synthetic testers (synthetic-testers.sql); nobody's staging sign-in carries over.
delete from sessions;
delete from auth_handoffs;
delete from email_codes;
