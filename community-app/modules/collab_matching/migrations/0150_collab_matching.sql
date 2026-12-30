-- collab_matching (Beginners welcome, Collective+ module 07): its own two tables, additive only. Block 0150–0159.
-- Nothing here changes the existing projects tables: a project is "Beginners welcome" while it has a row in
-- collab_matching_projects, and an "I'd like to help" is a row in collab_matching_interest that points at the ordinary
-- join request (project_requests) it made, so the owner answers it where they answer every request.
-- The switch row is not seeded: a kit switch with no row reads off (entitlements.js), and the row is made, off, the first
-- time a Super Admin touches the switch or its level.

-- Projects that welcome newer members, with the roles they would teach (role ids from the roles table, at most 8; an
-- empty list means any role) and a short note from the owner.
create table if not exists collab_matching_projects (
  project_id text primary key references projects (id) on delete cascade,
  learn_roles text not null default '[]' check (json_valid(learn_roles) and json_type(learn_roles) = 'array'),
  note text not null default '' check (length(note) <= 280),
  marked_by text references profiles (id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists collab_matching_projects_recent on collab_matching_projects (created_at);

-- Each "I'd like to help": who, on which project, for which role, and the join request it made.
create table if not exists collab_matching_interest (
  id text primary key,
  project_id text not null references projects (id) on delete cascade,
  requester_id text not null references profiles (id) on delete cascade,
  role_id text,
  request_id text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists collab_matching_interest_requester on collab_matching_interest (requester_id, created_at);
create index if not exists collab_matching_interest_project on collab_matching_interest (project_id, requester_id);
