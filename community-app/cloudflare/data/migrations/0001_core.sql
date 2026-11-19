-- Core: members, levels, sessions, module switches, audit log.
-- SQLite translation notes: uuid -> text (made in the Worker), timestamptz -> ISO text, enum -> text + check,
-- citext -> collate nocase, jsonb -> text + json_valid check.
create table if not exists profiles (
  id text primary key,
  email text not null collate nocase unique,
  display_name text not null check (length(trim(display_name)) between 1 and 80),
  platform_role text not null default 'member' check (platform_role in ('member', 'moderator', 'super_admin')),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Sessions: only a SHA-256 of the session token is stored, never the token itself.
create table if not exists sessions (
  token_hash text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  expires_at text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists sessions_profile on sessions (profile_id);

-- Module switches (missing row = on), same meaning as public.community_modules today.
create table if not exists community_modules (
  id text primary key,
  enabled integer not null default 1 check (enabled in (0, 1))
);

create table if not exists audit_log (
  id integer primary key autoincrement,
  actor_id text references profiles (id) on delete set null,
  area text not null,
  action text not null,
  detail text not null default '{}' check (json_valid(detail)),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists audit_log_newest on audit_log (created_at);

create trigger if not exists profiles_updated_at after update on profiles
when new.updated_at = old.updated_at
begin
  update profiles set updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where id = new.id;
end;
