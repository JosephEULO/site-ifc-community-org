-- Facebook joins the emailed code and Google (Joey, Nov 20, 2026).
-- SQLite can't change a check rule in place, so these two sign-in tables are rebuilt with 'facebook' allowed.
create table auth_identities_new (
  provider text not null check (provider in ('email', 'google', 'facebook')),
  subject text not null,
  profile_id text not null references profiles (id) on delete cascade,
  email text not null collate nocase,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at text,
  primary key (provider, subject)
);
insert into auth_identities_new (provider, subject, profile_id, email, created_at, last_used_at)
  select provider, subject, profile_id, email, created_at, last_used_at from auth_identities;
drop table auth_identities;
alter table auth_identities_new rename to auth_identities;
create index if not exists auth_identities_profile on auth_identities (profile_id);

-- The request log only holds the last day of limits, so it is simply made again.
drop table if exists auth_requests;
create table auth_requests (
  id integer primary key autoincrement,
  kind text not null check (kind in ('code_email', 'code_ip', 'verify_ip', 'google_ip', 'facebook_ip')),
  key_hash text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists auth_requests_key on auth_requests (kind, key_hash, created_at);
create index if not exists auth_requests_day on auth_requests (created_at);
