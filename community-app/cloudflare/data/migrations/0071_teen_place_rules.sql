-- Teen (13-17) membership, module 04: place rules (switch teen_jurisdiction_rules; src/rules/teenPlaces.js,
-- src/modules/teenPlaces.js; plan: docs/teen-membership/modules/04-jurisdiction-rules/). Minor-online laws differ by
-- country and US state, so the code decides nothing: a lawyer fills in one row per place and the code obeys it.
-- Fail closed: a place with no row, a row not marked reviewed, or a row set to block means teens can't join from there.
-- The seed rows are placeholders for the lawyer, all block and needs_legal_review, with no legal conclusion in them.
-- The switch starts off; a missing row also reads as off. Safe to run more than once.
insert or ignore into community_modules (id, enabled) values ('teen_jurisdiction_rules', 0);
create table if not exists teen_place_rules (
  code text primary key,
  country text not null,
  region text,
  allow_teens text not null default 'block' check (allow_teens in ('allow', 'allow_with_steps', 'block')),
  min_age integer not null default 13,
  guardian_consent_until_age integer not null default 18,
  age_of_majority integer not null default 18,
  covers_regions integer not null default 0 check (covers_regions in (0, 1)),
  extra_steps text,
  review_status text not null default 'needs_legal_review' check (review_status in ('needs_legal_review', 'reviewed')),
  reviewed_by text,
  reviewed_at text,
  review_by text,
  note text,
  updated_by text references profiles (id) on delete set null,
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
insert or ignore into teen_place_rules (code, country, region, note) values
  ('US', 'US', null, 'Placeholder for legal review. No legal conclusion has been made.'),
  ('US-NJ', 'US', 'NJ', 'Placeholder for legal review. No legal conclusion has been made.'),
  ('US-NY', 'US', 'NY', 'Placeholder for legal review. No legal conclusion has been made.'),
  ('US-CA', 'US', 'CA', 'Placeholder for legal review. No legal conclusion has been made.'),
  ('GB', 'GB', null, 'Placeholder for legal review. No legal conclusion has been made.');
