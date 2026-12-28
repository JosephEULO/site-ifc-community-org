-- The Community Code of Conduct (switch code_of_conduct, src/modules/conduct.js). Starts off. While on, a signed-in member
-- who hasn't agreed to the current version (src/legal/code-of-conduct.md) is asked to read it and agree before using the
-- community. One row per member and version, kept for good: a new version means everyone agrees again.
insert or ignore into community_modules (id, enabled) values ('code_of_conduct', 0);

create table if not exists conduct_agreements (
  profile_id text not null references profiles (id) on delete cascade,
  version text not null check (length(version) between 1 and 20),
  agreed_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (profile_id, version)
);
create index if not exists conduct_agreements_version on conduct_agreements (version);
