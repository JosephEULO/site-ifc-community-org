-- privacy_care (PRIV-001). Its own three tables; nothing reads or writes them until the Super Admin turns a switch on
-- (a kit switch with no row reads off). Safe to run more than once.

-- Work outside this database after an account is deleted (switch erase_everywhere): one row per place. detail holds the
-- address or id that place needs, and is blanked the moment the job is done; done rows go after 90 days.
create table if not exists privacy_erasures (
  id text primary key,
  job text not null check (job in ('website', 'brevo', 'onesignal', 'uploads')),
  detail text,
  tries integer not null default 0,
  created_at text not null,
  next_try_at text not null,
  done_at text,
  error text
);
create index if not exists privacy_erasures_due on privacy_erasures (done_at, next_try_at);

-- A member's own yes to keeping their union status (switch union_status_consent). No row: not agreed.
create table if not exists privacy_union_consent (
  profile_id text primary key references profiles (id) on delete cascade,
  agreed_at text not null
);

-- Members the team removed (switch removal_record): the address scrambled with the service's own secret, never the address,
-- a name or an id. Goes on keep_until, two years on.
create table if not exists privacy_removals (
  email_hash text primary key,
  reason text not null,
  removed_at text not null,
  keep_until text not null
);
