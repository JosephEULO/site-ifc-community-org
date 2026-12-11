-- Sign-in: emailed codes and Google. No passwords are ever stored.
-- Codes, session tokens, hand-off codes and connection addresses are kept only as keyed hashes (HMAC with AUTH_SECRET).
insert or ignore into community_modules (id, enabled) values ('open_join', 1); -- off: only existing members can sign in

create table if not exists auth_identities (
  provider text not null check (provider in ('email', 'google')),
  subject text not null,                 -- Google's account id, or the email address
  profile_id text not null references profiles (id) on delete cascade,
  email text not null collate nocase,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at text,
  primary key (provider, subject)
);
create index if not exists auth_identities_profile on auth_identities (profile_id);

create table if not exists email_codes (
  id integer primary key autoincrement,
  email text not null collate nocase,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at text not null,
  used_at text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists email_codes_email on email_codes (email, created_at);
create index if not exists email_codes_day on email_codes (created_at);

-- One row per sign-in request, for the hourly and daily limits. Deleted after a day.
create table if not exists auth_requests (
  id integer primary key autoincrement,
  kind text not null check (kind in ('code_email', 'code_ip', 'verify_ip', 'google_ip')),
  key_hash text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists auth_requests_key on auth_requests (kind, key_hash, created_at);
create index if not exists auth_requests_day on auth_requests (created_at);

create table if not exists oauth_states (
  state_hash text primary key,
  verifier text not null,                -- PKCE verifier, used once, gone within 10 minutes
  nonce text not null,
  redirect_to text not null,
  expires_at text not null
);

-- A short-lived, single-use code that carries a new session from the Worker back to the app without putting
-- the session token in an address.
create table if not exists auth_handoffs (
  code_hash text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  is_new integer not null default 0,
  expires_at text not null
);
