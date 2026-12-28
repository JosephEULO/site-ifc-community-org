-- The Founding Member badge (switch founding_member_badge; src/modules/foundingMember.js). Members whose account was created
-- before 2027-01-01T05:00:00Z (midnight in New York on Jan 1, 2027) get a gold "Founding Member" badge on their profile and
-- member cards. That is worked out from profiles.created_at every time, so no flag is stored and nothing needs backfilling.
-- The Super Admin can grant or revoke it by hand: founding_member_overrides keeps only those hand-set exceptions (it starts
-- empty, which means everyone follows their join date); every change is audited. The switch starts off; a missing row
-- also reads as off, and off nobody is shown as a Founding Member. Safe to run more than once.
insert or ignore into community_modules (id, enabled) values ('founding_member_badge', 0);
create table if not exists founding_member_overrides (
  profile_id text primary key references profiles (id) on delete cascade,
  status text not null check (status in ('granted', 'revoked')),
  set_by text references profiles (id) on delete set null,
  set_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
