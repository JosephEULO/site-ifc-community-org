-- Legal policies on D1: Supabase's 20261120090000_legal_policies.sql (file 73) and 20261120100000_policy_acceptances_keep_on_delete.sql
-- (file 74), as they stand together after both ran on staging.
--   * The legal_policies switch starts off, as file 73 leaves it ("insert or ignore": a switch already set stays; the data
--     move's "insert or replace" brings staging's own value).
--   * policy_acceptances: which policy, which version, when, and where (join, Google, Facebook, the Lab application).
--     Types as 0006_full_schema.sql translates them: bigint identity -> integer primary key, timestamptz -> ISO text,
--     uuid -> text. char_length(policy_version) between 1 and 40 -> length() (SQLite counts characters, as Postgres does).
--   * File 74: profile_id may be empty, and deleting a profile empties it ("on delete set null") instead of failing.
--     On D1 an account deletion keeps the profile row (it becomes "Deleted member", as private.erase_account leaves it on
--     Supabase), so the acceptances stay tied to that row; only a profile row deleted outright empties profile_id.
--   * Append-only for every role (file 74's revokes): the two triggers refuse any change or removal, in Postgres's words.
--     The one change let through is the "on delete set null" above: profile_id emptied, nothing else touched, and only
--     once the profile row is gone.
--   * Each trigger keeps "begin ... end;" on one line: the migration splitter in test/helpers.mjs and tools/move-data
--     (splitSql) only ends a trigger statement that way (a "begin" at a line's end keeps it open to the end of the file).

insert or ignore into community_modules (id, enabled) values ('legal_policies', 0);

create table if not exists "policy_acceptances" (
  "id" integer not null,
  "profile_id" text,
  "policy" text not null check ("policy" in ('terms', 'privacy', 'deletion')),
  "policy_version" text not null check (length("policy_version") between 1 and 40),
  "accepted_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "source" text not null check ("source" in ('join', 'join_google', 'join_facebook', 'lab_application')),
  "recorded_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("profile_id") references "profiles" ("id") on delete set null
);
create index if not exists policy_acceptances_by_member on policy_acceptances (profile_id, policy, accepted_at desc);

create trigger if not exists policy_acceptances_no_update before update on policy_acceptances
when not (old.profile_id is not null and new.profile_id is null
  and new.id = old.id and new.policy = old.policy and new.policy_version = old.policy_version
  and new.accepted_at = old.accepted_at and new.source = old.source and new.recorded_at = old.recorded_at
  and not exists (select 1 from profiles where id = old.profile_id))
begin select raise(abort, 'permission denied for table policy_acceptances'); end;

create trigger if not exists policy_acceptances_no_delete before delete on policy_acceptances
begin select raise(abort, 'permission denied for table policy_acceptances'); end;
