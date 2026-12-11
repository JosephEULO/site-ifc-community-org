-- Chapters (Joey, Nov 18, 2026: "Build it"; Nov 20: ten chapters, each on its own subdomain, one template, module switches
-- per chapter, guest preview). Local chapters of the one Collective, on this same database. The Supabase version (file 72)
-- was never run; this is its D1 form, and the community moved off Supabase on Nov 27.
--   - Each chapter is a site at <slug>.theindiefilmcollective.org, served by the same community app: the app reads the
--     address and opens that chapter's home. The slug is the subdomain.
--   - What differs between chapters lives here: name, area line, cover, time zone, language, which pages its site shows
--     (chapter_modules, a missing row is off) and whether guests may look around (guest_preview).
--   - Every chapter starts closed (is_open 0): only the Super Admin and the chapter's coordinators see it.
--   - Area rule (Joey, Nov 20: "Only filmmakers from that chapter area can participate", "Others a visit", "Unless
--     invited"): chapter_areas lists the places a chapter covers (a country, a region in it, or a city in that). Members
--     whose place (member_places) is one of them join and write in the chapter's Space; everyone else visits. The Super
--     Admin and coordinators invite members from elsewhere; the Super Admin can keep a member out (chapter_access).
-- D1 has no row security: the data Worker (src/modules/chapters.js) checks every rule and writes the audit lines.
-- Two switches, both off to start (a missing row also reads as off): 'chapters' and 'guest_preview'.
-- Booleans are 0/1, times ISO text, ids text.
insert or ignore into community_modules (id, enabled) values ('chapters', 0), ('guest_preview', 0);

create table if not exists chapters (
  id text primary key,
  slug text not null collate nocase check (length(slug) between 1 and 32 and slug not glob '*[^a-z0-9-]*'
    and slug not like '-%' and slug not like '%-'
    and slug not in ('www', 'api', 'api-dev', 'api-staging', 'app', 'admin', 'community', 'staging', 'dev', 'mail', 'email', 'smtp',
      'festival', 'festivals', 'lab', 'help', 'support', 'status', 'cdn', 'media', 'static', 'assets', 'auth', 'login', 'blog', 'shop',
      'docs', 'ns1', 'ns2')),
  name text not null check (length(trim(name)) between 2 and 80),
  area text not null default '' check (length(area) <= 80),
  description text not null default '' check (length(description) <= 1000),
  cover text check (cover is null or json_valid(cover)),
  space_id text references spaces (id) on delete set null,
  position integer not null default 0,
  time_zone text not null default 'America/New_York' check (length(time_zone) between 3 and 64),
  language text not null default 'en' check (language in ('en', 'es', 'fr', 'pt')),
  is_open integer not null default 0 check (is_open in (0, 1)),
  guest_preview integer not null default 0 check (guest_preview in (0, 1)),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by text references profiles (id) on delete set null
);
create unique index if not exists chapters_slug on chapters (slug collate nocase);
create unique index if not exists chapters_space on chapters (space_id) where space_id is not null;
create index if not exists chapters_in_order on chapters (position, name);

create table if not exists chapter_members (
  chapter_id text not null references chapters (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  joined_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (chapter_id, profile_id)
);
create index if not exists chapter_members_by_member on chapter_members (profile_id);

-- made_space_moderator and made_space_member: the role made them a moderator or a member of the chapter's Space, so taking
-- the role away takes only that away (Code check M1 on file 72).
create table if not exists chapter_coordinators (
  chapter_id text not null references chapters (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  made_space_moderator integer not null default 0 check (made_space_moderator in (0, 1)),
  made_space_member integer not null default 0 check (made_space_member in (0, 1)),
  added_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  added_by text references profiles (id) on delete set null,
  primary key (chapter_id, profile_id)
);
create index if not exists chapter_coordinators_by_member on chapter_coordinators (profile_id);

-- The pages a chapter's site shows, by menu id. A missing row is off; the community-wide switch has to be on too.
create table if not exists chapter_modules (
  chapter_id text not null references chapters (id) on delete cascade,
  module_id text not null check (length(module_id) between 2 and 41),
  enabled integer not null check (enabled in (0, 1)),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by text references profiles (id) on delete set null,
  primary key (chapter_id, module_id)
);

-- The places a chapter covers. An empty region covers the whole country; an empty city the whole region. Names as the
-- city list has them (member_places): "New Jersey", "Île-de-France", "Bangkok".
create table if not exists chapter_areas (
  id text primary key,
  chapter_id text not null references chapters (id) on delete cascade,
  country_code text not null check (length(country_code) = 2 and country_code = upper(country_code) and country_code not glob '*[^A-Z]*'),
  region text not null default '' check (length(region) <= 80),
  city text not null default '' check (length(city) <= 80),
  added_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  added_by text references profiles (id) on delete set null,
  check (region <> '' or city = '')
);
create unique index if not exists chapter_areas_place on chapter_areas (chapter_id, country_code, lower(region), lower(city));

-- Invites (allowed 1, from the Super Admin or the chapter's coordinators) and holds (allowed 0, the Super Admin's). No row:
-- the member's place decides. Who and when are kept here; the audit log keeps every invite, hold and take-back.
create table if not exists chapter_access (
  chapter_id text not null references chapters (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  allowed integer not null check (allowed in (0, 1)),
  set_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  set_by text references profiles (id) on delete set null,
  primary key (chapter_id, profile_id)
);

-- Joey's ten, in his order, all closed. Fixed ids, so re-running this file adds nothing twice.
insert or ignore into chapters (id, slug, name, area, description, time_zone, language, position) values
  ('c4a7e000-0000-4000-8000-000000000001', 'nyc', 'New York City', 'New York, NY', 'Indie filmmakers in the five boroughs: meetups, shoots and screenings across New York City.', 'America/New_York', 'en', 1),
  ('c4a7e000-0000-4000-8000-000000000002', 'newjersey', 'New Jersey', 'Statewide', 'Indie filmmakers across New Jersey, from Jersey City to Cape May: meetups, shoots and screenings.', 'America/New_York', 'en', 2),
  ('c4a7e000-0000-4000-8000-000000000003', 'chicago', 'Chicago', 'Chicago, IL', 'Indie filmmakers in Chicago and around it: meetups, shoots and screenings.', 'America/Chicago', 'en', 3),
  ('c4a7e000-0000-4000-8000-000000000004', 'philly', 'Philadelphia', 'Philadelphia, PA', 'Indie filmmakers in Philadelphia: meetups, shoots and screenings.', 'America/New_York', 'en', 4),
  ('c4a7e000-0000-4000-8000-000000000005', 'orlando', 'Orlando', 'Orlando, FL', 'Indie filmmakers in Orlando and Central Florida: meetups, shoots and screenings.', 'America/New_York', 'en', 5),
  ('c4a7e000-0000-4000-8000-000000000006', 'vegas', 'Las Vegas', 'Las Vegas, NV', 'Indie filmmakers in Las Vegas: meetups, shoots and screenings.', 'America/Los_Angeles', 'en', 6),
  ('c4a7e000-0000-4000-8000-000000000007', 'london', 'London', 'London, UK', 'Indie filmmakers in London: meetups, shoots and screenings.', 'Europe/London', 'en', 7),
  ('c4a7e000-0000-4000-8000-000000000008', 'paris', 'Paris', 'Paris, France', 'Indie filmmakers in Paris: meetups, shoots and screenings.', 'Europe/Paris', 'fr', 8),
  ('c4a7e000-0000-4000-8000-000000000009', 'bangkok', 'Bangkok', 'Bangkok, Thailand', 'Indie filmmakers in Bangkok: meetups, shoots and screenings.', 'Asia/Bangkok', 'en', 9),
  ('c4a7e000-0000-4000-8000-000000000010', 'brazil', 'Brazil', 'Countrywide', 'Indie filmmakers across Brazil: meetups, shoots and screenings.', 'America/Sao_Paulo', 'pt', 10);

-- Each of the ten starts with the community's pages on (the community-wide switches still decide), so an opened chapter
-- looks like the community until the Super Admin trims it. A chapter added later starts with none. Rough Cuts and
-- Challenges aren't chapter pages: they live on the festival site.
insert or ignore into chapter_modules (chapter_id, module_id, enabled)
select c.id, m.value, 1 from chapters c
join json_each('["feed", "discover", "spaces", "lounge", "lab", "members", "projects", "casting", "jobs", "screening", "events", "talent", "resources", "fiscal", "perks", "connections", "messages"]') m
where c.id like 'c4a7e000-0000-4000-8000-0000000000%';

-- The places each chapter covers, to start (the Super Admin edits them in Admin, Chapters). Fixed ids too.
insert or ignore into chapter_areas (id, chapter_id, country_code, region, city) values
  ('c4a7a000-0000-4000-8000-000000000101', 'c4a7e000-0000-4000-8000-000000000001', 'US', 'New York', 'New York City'),
  ('c4a7a000-0000-4000-8000-000000000102', 'c4a7e000-0000-4000-8000-000000000001', 'US', 'New York', 'Manhattan'),
  ('c4a7a000-0000-4000-8000-000000000103', 'c4a7e000-0000-4000-8000-000000000001', 'US', 'New York', 'Brooklyn'),
  ('c4a7a000-0000-4000-8000-000000000104', 'c4a7e000-0000-4000-8000-000000000001', 'US', 'New York', 'Queens'),
  ('c4a7a000-0000-4000-8000-000000000105', 'c4a7e000-0000-4000-8000-000000000001', 'US', 'New York', 'The Bronx'),
  ('c4a7a000-0000-4000-8000-000000000106', 'c4a7e000-0000-4000-8000-000000000001', 'US', 'New York', 'Bronx'),
  ('c4a7a000-0000-4000-8000-000000000107', 'c4a7e000-0000-4000-8000-000000000001', 'US', 'New York', 'Staten Island'),
  ('c4a7a000-0000-4000-8000-000000000108', 'c4a7e000-0000-4000-8000-000000000001', 'US', 'New York', 'Long Island City'),
  ('c4a7a000-0000-4000-8000-000000000201', 'c4a7e000-0000-4000-8000-000000000002', 'US', 'New Jersey', ''),
  ('c4a7a000-0000-4000-8000-000000000301', 'c4a7e000-0000-4000-8000-000000000003', 'US', 'Illinois', 'Chicago'),
  ('c4a7a000-0000-4000-8000-000000000302', 'c4a7e000-0000-4000-8000-000000000003', 'US', 'Illinois', 'Evanston'),
  ('c4a7a000-0000-4000-8000-000000000303', 'c4a7e000-0000-4000-8000-000000000003', 'US', 'Illinois', 'Oak Park'),
  ('c4a7a000-0000-4000-8000-000000000304', 'c4a7e000-0000-4000-8000-000000000003', 'US', 'Illinois', 'Cicero'),
  ('c4a7a000-0000-4000-8000-000000000305', 'c4a7e000-0000-4000-8000-000000000003', 'US', 'Illinois', 'Skokie'),
  ('c4a7a000-0000-4000-8000-000000000401', 'c4a7e000-0000-4000-8000-000000000004', 'US', 'Pennsylvania', 'Philadelphia'),
  ('c4a7a000-0000-4000-8000-000000000402', 'c4a7e000-0000-4000-8000-000000000004', 'US', 'Pennsylvania', 'Upper Darby'),
  ('c4a7a000-0000-4000-8000-000000000501', 'c4a7e000-0000-4000-8000-000000000005', 'US', 'Florida', 'Orlando'),
  ('c4a7a000-0000-4000-8000-000000000502', 'c4a7e000-0000-4000-8000-000000000005', 'US', 'Florida', 'Kissimmee'),
  ('c4a7a000-0000-4000-8000-000000000503', 'c4a7e000-0000-4000-8000-000000000005', 'US', 'Florida', 'Winter Park'),
  ('c4a7a000-0000-4000-8000-000000000504', 'c4a7e000-0000-4000-8000-000000000005', 'US', 'Florida', 'Sanford'),
  ('c4a7a000-0000-4000-8000-000000000505', 'c4a7e000-0000-4000-8000-000000000005', 'US', 'Florida', 'Altamonte Springs'),
  ('c4a7a000-0000-4000-8000-000000000506', 'c4a7e000-0000-4000-8000-000000000005', 'US', 'Florida', 'Oviedo'),
  ('c4a7a000-0000-4000-8000-000000000601', 'c4a7e000-0000-4000-8000-000000000006', 'US', 'Nevada', 'Las Vegas'),
  ('c4a7a000-0000-4000-8000-000000000602', 'c4a7e000-0000-4000-8000-000000000006', 'US', 'Nevada', 'North Las Vegas'),
  ('c4a7a000-0000-4000-8000-000000000603', 'c4a7e000-0000-4000-8000-000000000006', 'US', 'Nevada', 'Henderson'),
  ('c4a7a000-0000-4000-8000-000000000604', 'c4a7e000-0000-4000-8000-000000000006', 'US', 'Nevada', 'Paradise'),
  ('c4a7a000-0000-4000-8000-000000000605', 'c4a7e000-0000-4000-8000-000000000006', 'US', 'Nevada', 'Spring Valley'),
  ('c4a7a000-0000-4000-8000-000000000606', 'c4a7e000-0000-4000-8000-000000000006', 'US', 'Nevada', 'Enterprise'),
  ('c4a7a000-0000-4000-8000-000000000701', 'c4a7e000-0000-4000-8000-000000000007', 'GB', 'England', 'London'),
  ('c4a7a000-0000-4000-8000-000000000702', 'c4a7e000-0000-4000-8000-000000000007', 'GB', 'England', 'City of London'),
  ('c4a7a000-0000-4000-8000-000000000703', 'c4a7e000-0000-4000-8000-000000000007', 'GB', 'England', 'Westminster'),
  ('c4a7a000-0000-4000-8000-000000000801', 'c4a7e000-0000-4000-8000-000000000008', 'FR', 'Île-de-France', ''),
  ('c4a7a000-0000-4000-8000-000000000901', 'c4a7e000-0000-4000-8000-000000000009', 'TH', 'Bangkok', ''),
  ('c4a7a000-0000-4000-8000-000000000902', 'c4a7e000-0000-4000-8000-000000000009', 'TH', 'Nonthaburi', ''),
  ('c4a7a000-0000-4000-8000-000000000903', 'c4a7e000-0000-4000-8000-000000000009', 'TH', 'Samut Prakan', ''),
  ('c4a7a000-0000-4000-8000-000000001001', 'c4a7e000-0000-4000-8000-000000000010', 'BR', '', '');
