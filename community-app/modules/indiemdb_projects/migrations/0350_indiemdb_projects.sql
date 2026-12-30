-- indiemdb_projects (INDIEMDB-001, Collective+ module 21): a project owner's choice to publish a project on IndieMDb, and
-- each team member's answer to being named on it. No answer means not named. Turning the switch off hides the pages and
-- keeps these rows. Safe to run before the switch is on and safe to run twice.
create table if not exists indiemdb_projects_published (
  project_id text primary key references projects (id) on delete cascade,
  published integer not null default 0 check (published in (0, 1)),
  published_by text references profiles (id) on delete set null,
  published_at text,
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create table if not exists indiemdb_projects_credits (
  project_id text not null references projects (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  answer text not null check (answer in ('yes', 'no')),
  answered_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (project_id, profile_id)
);
create index if not exists indiemdb_projects_credits_person on indiemdb_projects_credits (profile_id);
