-- indiemdb_connector (INDIEMDB-001, Collective+ module 03): one-time sign-in codes for IndieMDb. A signed-in member asks
-- for a code on the community; IndieMDb's server trades it once, within five minutes, for who the member is, proving
-- itself with the shared key and the PKCE verifier that matches code_challenge. Only the SHA-256 of a code is stored,
-- never the code. Safe to run before the switch is on and safe to run twice.
create table if not exists indiemdb_connector_signin_codes (
  code_hash text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  code_challenge text not null,
  state text not null,
  expires_at text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists indiemdb_connector_signin_codes_expiry on indiemdb_connector_signin_codes (expires_at);
