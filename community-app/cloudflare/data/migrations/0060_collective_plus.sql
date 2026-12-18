-- Collective+ levels (owner, Dec 18, 2026: "Separate options"; src/modules/collectivePlus.js).
-- Switch collective_plus, off to start. While it is off every level check is the ladder it always was.
-- An extra adds Talent or Creator to a member's main level, for a set time or with no end: Talent & Creator is one
-- account and one profile holding both. No stored level changes, so no table that checks level names is rebuilt.
insert or ignore into community_modules (id, enabled) values ('collective_plus', 0);

create table if not exists collective_plus_extras (
  id text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  tier text not null check (tier in ('talent', 'filmmaker')),
  starts_at text not null,
  ends_at text,
  source text not null default 'staff' check (source in ('reward', 'plan', 'staff')),
  note text,
  granted_by text references profiles (id) on delete set null,
  granted_at text not null,
  revoked_at text,
  revoked_by text references profiles (id) on delete set null
);
create index if not exists collective_plus_extras_profile on collective_plus_extras (profile_id, revoked_at);
