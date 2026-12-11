-- Onboarding: the public site's sign-up cards (SQLite version of SQL file 67).
insert or ignore into community_modules (id, enabled) values ('onboarding', 0);

create table if not exists onboarding_signups (
  id text primary key,
  email text not null unique check (length(email) <= 254 and email = lower(email)),
  first_name text not null check (length(trim(first_name)) between 1 and 60),
  last_name text not null check (length(trim(last_name)) between 1 and 60),
  role text not null check (length(trim(role)) between 1 and 60),
  role_other text check (role_other is null or length(trim(role_other)) between 1 and 60),
  country text not null check (length(trim(country)) between 1 and 80),
  state text check (state is null or length(trim(state)) between 1 and 80),
  city text not null check (length(trim(city)) between 1 and 80),
  work_link text check (work_link is null or (length(work_link) <= 300 and (work_link like 'http://%' or work_link like 'https://%'))),
  -- Postgres text[] -> a JSON list of up to 6 of the allowed choices (checked in the Worker too).
  why_joining text not null default '[]' check (json_valid(why_joining) and json_type(why_joining) = 'array' and json_array_length(why_joining) <= 6),
  status text not null default 'new' check (status in ('new', 'invited', 'joined')),
  invite_token text unique check (invite_token is null or length(invite_token) = 64),
  invite_expires_at text,
  invited_at text,
  invited_by text references profiles (id) on delete set null,
  invite_count integer not null default 0 check (invite_count >= 0),
  joined_at text,
  profile_id text references profiles (id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  check (role <> 'other' or role_other is not null)
);
create index if not exists onboarding_signups_newest on onboarding_signups (created_at);

-- Short-lived list for the hourly limits: a hashed connection only, deleted after a day.
create table if not exists onboarding_signup_attempts (
  id integer primary key autoincrement,
  ip_hash text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists onboarding_signup_attempts_ip on onboarding_signup_attempts (ip_hash, created_at);
create index if not exists onboarding_signup_attempts_day on onboarding_signup_attempts (created_at);
