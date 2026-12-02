-- Independent Crews (Joey, Dec 2, 2026). His words: "A crew is a team of members who work on projects, film challenges
-- together. Each member can list equipment and gear they wish the team to use during a project or challenge. Crews will
-- have their own special groups. Where team members will be listed by the role they take on for that crew. Also in the
-- crew area is a section of locations, resources, and props that crew has access to or allowed to use." Also: "Crews are
-- separate from projects", "it'd be better not to affiliate it with a chapter at all and let the crew be the unit of
-- people that actually do the work" (so a crew has no chapter; it types where it's based, e.g. "Elizabeth, New Jersey"), "Crews can also
-- enter challenges", new crews need his approval ("With my approval"), and the basic crew roles are his list (the app
-- keeps the labels; src/modules/crews.js keeps the keys). The Producer is the crew lead; a Co-lead has the same powers;
-- a Guest joins for one project or challenge.
--
-- Not every crew works in one place (Joey: "editors can edit from around the world... They could be anywhere in the
-- world"): work_mode says In person, Remote or Both, a Remote crew's home base can stay empty, and each open role can be
-- marked Remote OK so a local crew can still find an editor, colorist or sound designer anywhere. No location tracking.
--
-- Switch independent_crews starts off; a missing row also reads as off (src/modules/crews.js). While it's off only the
-- Super Admin sees crews.

insert or ignore into community_modules (id, enabled) values ('independent_crews', 0);

-- A crew. pending until a Super Admin approves it (declined crews stay so the member who asked sees the answer).
-- space_id: the crew's private group, a private Room made when the crew is approved.
create table if not exists crews (
  id text primary key,
  slug text not null unique collate nocase check (length(slug) between 2 and 60 and slug not glob '*[^a-z0-9-]*'),
  name text not null check (length(trim(name)) between 2 and 80),
  tagline text not null default '' check (length(tagline) <= 160),
  about text not null default '' check (length(about) <= 2000),
  home_base text not null default '' check (length(home_base) <= 80),
  work_mode text not null default 'in_person' check (work_mode in ('in_person', 'remote', 'both')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'archived')),
  decision_note text not null default '' check (length(decision_note) <= 500),
  space_id text references spaces (id) on delete set null,
  now_working_on text not null default '' check (length(now_working_on) <= 120),
  created_by text references profiles (id) on delete set null,
  decided_by text references profiles (id) on delete set null,
  decided_at text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists crews_status on crews (status, name);

-- Who is in a crew and the role they take on in it. One role each; one Producer per crew (the crew lead).
create table if not exists crew_members (
  crew_id text not null references crews (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  crew_role text not null check (length(crew_role) between 1 and 40),
  standing text not null default 'member' check (standing in ('member', 'co_lead', 'guest')),
  guest_for text not null default '' check (length(guest_for) <= 120),
  joined_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (crew_id, profile_id)
);
create unique index if not exists crew_members_one_producer on crew_members (crew_id) where crew_role = 'producer';
create index if not exists crew_members_profile on crew_members (profile_id);

-- Roles the crew is looking to fill.
create table if not exists crew_open_roles (
  crew_id text not null references crews (id) on delete cascade,
  crew_role text not null check (length(crew_role) between 1 and 40),
  remote_ok integer not null default 0 check (remote_ok in (0, 1)),
  primary key (crew_id, crew_role)
);

-- Join requests (a member asks) and invites (the Producer or a Co-lead asks a member).
create table if not exists crew_requests (
  id text primary key,
  crew_id text not null references crews (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  kind text not null check (kind in ('join', 'invite')),
  crew_role text not null check (length(crew_role) between 1 and 40),
  standing text not null default 'member' check (standing in ('member', 'co_lead', 'guest')),
  guest_for text not null default '' check (length(guest_for) <= 120),
  message text not null default '' check (length(message) <= 500),
  status text not null default 'waiting' check (status in ('waiting', 'accepted', 'declined', 'withdrawn')),
  created_by text references profiles (id) on delete set null,
  decided_by text references profiles (id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at text
);
create unique index if not exists crew_requests_one_waiting on crew_requests (crew_id, profile_id) where status = 'waiting';
create index if not exists crew_requests_profile on crew_requests (profile_id, status);

-- Gear each member offers the crew, and who has it signed out for what.
create table if not exists crew_gear (
  id text primary key,
  crew_id text not null references crews (id) on delete cascade,
  owner_id text not null references profiles (id) on delete cascade,
  item text not null check (length(trim(item)) between 1 and 120),
  notes text not null default '' check (length(notes) <= 300),
  out_to text references profiles (id) on delete set null,
  out_for text not null default '' check (length(out_for) <= 120),
  out_at text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists crew_gear_crew on crew_gear (crew_id, created_at);

-- The crew area: locations, resources and props the crew has access to or is allowed to use.
create table if not exists crew_area_items (
  id text primary key,
  crew_id text not null references crews (id) on delete cascade,
  kind text not null check (kind in ('location', 'resource', 'prop')),
  name text not null check (length(trim(name)) between 1 and 120),
  notes text not null default '' check (length(notes) <= 300),
  added_by text references profiles (id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists crew_area_items_crew on crew_area_items (crew_id, kind, created_at);

-- The shared calendar: each member marks days free or busy; the Producer or a Co-lead plans shoot days.
create table if not exists crew_availability (
  crew_id text not null references crews (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  day text not null check (day glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  status text not null check (status in ('free', 'busy')),
  primary key (crew_id, profile_id, day)
);
create table if not exists crew_shoot_days (
  crew_id text not null references crews (id) on delete cascade,
  day text not null check (day glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  note text not null default '' check (length(note) <= 120),
  created_by text references profiles (id) on delete set null,
  primary key (crew_id, day)
);

-- Projects the crew worked on. Projects stay in Projects; this only links them to the crew's page.
create table if not exists crew_projects (
  crew_id text not null references crews (id) on delete cascade,
  project_id text not null references projects (id) on delete cascade,
  added_by text references profiles (id) on delete set null,
  added_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (crew_id, project_id)
);

-- Crews saved by members (Joey, Nov 27: anything saveable shows in Saved).
create table if not exists crew_saves (
  profile_id text not null references profiles (id) on delete cascade,
  crew_id text not null references crews (id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (profile_id, crew_id)
);

-- A challenge entry made for a crew (by its Producer or a Co-lead). Null: a member's own entry, as before.
alter table challenge_entries add column crew_id text references crews (id) on delete set null;
create index if not exists challenge_entries_crew on challenge_entries (crew_id);
-- One entry per crew per challenge, even if two leads press Enter at the same moment.
create unique index if not exists challenge_entries_one_per_crew on challenge_entries (challenge_id, crew_id) where crew_id is not null;

-- The crew's private group. A Room with crew_id set follows the crew: no invite links or personal invites, so only
-- people in the crew are in its Room (src/modules/spaces.js).
alter table spaces add column crew_id text references crews (id) on delete set null;
