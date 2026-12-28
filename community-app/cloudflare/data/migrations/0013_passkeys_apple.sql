-- Passkeys and Sign in with Apple (Joey, Nov 27, 2026). Both start switched off: the Worker reads a missing row for
-- these two as off too, so nothing opens before a Super Admin turns it on.
insert or ignore into community_modules (id, enabled) values ('signin_passkeys', 0), ('signin_apple', 0);

-- SQLite can't change a check rule in place, so the sign-in identities table is rebuilt with 'apple' allowed
-- (the same way 0005_facebook.sql added 'facebook'). Every row is copied as it is.
create table auth_identities_new (
  provider text not null check (provider in ('email', 'google', 'facebook', 'apple')),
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

-- The request log only holds the last day of limits, so it is simply made again with the two new kinds.
drop table if exists auth_requests;
create table auth_requests (
  id integer primary key autoincrement,
  kind text not null check (kind in ('code_email', 'code_ip', 'verify_ip', 'google_ip', 'facebook_ip', 'apple_ip', 'passkey_ip')),
  key_hash text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists auth_requests_key on auth_requests (kind, key_hash, created_at);
create index if not exists auth_requests_day on auth_requests (created_at);

-- A member's passkeys: one row per device. Only the public key is kept (the private key never leaves the device).
create table if not exists passkeys (
  credential_id text primary key,          -- the authenticator's credential id, base64url
  profile_id text not null references profiles (id) on delete cascade,
  public_key text not null,                -- JSON Web Key (EC P-256 or RSA)
  alg integer not null check (alg in (-7, -257)), -- ES256 or RS256
  sign_count integer not null default 0,
  name text not null default 'Passkey',
  transports text,                         -- JSON list the browser reported, offered back at sign-in
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at text
);
create index if not exists passkeys_profile on passkeys (profile_id);

-- WebAuthn challenges: random, single use, gone within 5 minutes. Kept only as keyed hashes.
create table if not exists webauthn_challenges (
  challenge_hash text primary key,
  purpose text not null check (purpose in ('register', 'sign_in')),
  profile_id text references profiles (id) on delete cascade, -- the member adding a passkey; null for sign-in
  expires_at text not null
);
