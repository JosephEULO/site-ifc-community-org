-- Teen (13-17) membership, module 01: the policy core (switch teen_membership; src/modules/teen.js, src/rules/teen.js;
-- plan: docs/teen-membership/). The beta stays 18+: the switch starts off and cannot be turned on until the safety
-- modules, a lawyer-reviewed place rule and the safeguarding checklist exist (the interlock in teen.js). A missing row also
-- reads as off. member_age starts empty, and no row means an ordinary adult account, so nothing changes for anyone.
-- birth_date is restricted: no route returns it. Safe to run more than once.
insert or ignore into community_modules (id, enabled) values ('teen_membership', 0);
create table if not exists member_age (
  profile_id text primary key references profiles (id) on delete cascade,
  birth_date text,
  age_band text not null default 'adult' check (age_band in ('adult', 'teen_pending', 'teen', 'teen_aging_out')),
  place_country text,
  place_region text,
  band_changed_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists member_age_band on member_age (age_band);
