-- learning_paths (Collective+ module 04, LEARN-001): guided learning paths. Block 0200–0209. Only this module's own tables;
-- no switch row is added, so the feature stays off for everyone (the team too) until the Super Admin adds it (R-001).
create table if not exists learning_paths (
  id text primary key default (lower(hex(randomblob(8)))),
  slug text not null unique check (length(slug) between 3 and 60 and slug not glob '*[^a-z0-9-]*'),
  title text not null check (length(trim(title)) between 1 and 120),
  summary text not null default '' check (length(summary) <= 600),
  level text not null default 'beginner' check (level in ('beginner', 'intermediate', 'advanced')),
  status text not null default 'draft' check (status in ('draft', 'published')),
  sort integer not null default 0,
  created_by text references profiles (id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  trashed_at text
);
create index if not exists learning_paths_listed on learning_paths (status, sort) where trashed_at is null;

-- Each step points at something members already have (a resource, an event, a challenge), a video link or a short
-- written lesson. ref_id is not a foreign key: the step keeps its title when what it points at is removed.
create table if not exists learning_path_steps (
  id text primary key default (lower(hex(randomblob(8)))),
  path_id text not null references learning_paths (id) on delete cascade,
  position integer not null check (position between 1 and 50),
  kind text not null check (kind in ('resource', 'event', 'challenge', 'video', 'lesson')),
  title text not null check (length(trim(title)) between 1 and 120),
  ref_id text check (ref_id is null or length(ref_id) between 1 and 64),
  url text check (url is null or (url like 'https://%' and length(url) <= 500)),
  body text not null default '' check (length(body) <= 4000),
  check ((kind in ('resource', 'event', 'challenge') and ref_id is not null) or (kind = 'video' and url is not null) or (kind = 'lesson' and length(trim(body)) > 0))
);
create index if not exists learning_path_steps_path on learning_path_steps (path_id, position);

create table if not exists learning_path_progress (
  path_id text not null references learning_paths (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  started_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at text,
  primary key (path_id, profile_id)
);

create table if not exists learning_path_step_done (
  step_id text not null references learning_path_steps (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  done_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (step_id, profile_id)
);
