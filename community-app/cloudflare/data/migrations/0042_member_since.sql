-- The year a member's banner says they have been a member since (profile_banner_v2, owner-approved Dec 13, 2026).
-- Null means the year they joined this site (profiles.created_at). Only the Super Admin sets or clears it, for any
-- member (POST /profile/member-since); members cannot change their own. Each change is in the audit log with the
-- Super Admin as the actor. The upper bound (no later than the current year) is checked by the data service, since a
-- check constraint cannot read the date.
alter table profiles add column member_since_year integer check (member_since_year is null or member_since_year >= 2000);
