-- table_reads (TALENT-001; docs/collective-plus/modules/12-table-reads). Its own three tables. The switch table_reads
-- starts off (a kit switch with no row reads off), so nothing here is read until the Super Admin turns it on.
--
-- A table read is an event in Events that its host marks as one: the script, the characters (roles) to read, and the
-- script sides, which only the host and the readers the host confirmed can see. A member asks for a role; the host
-- confirms or declines. A role has one reader unless the host allows more (seats, up to 10). Nothing here changes the
-- events table: deleting the event deletes its table read. Safe to run more than once.
create table if not exists table_reads (
  event_id text primary key references events (id) on delete cascade,
  host_id text references profiles (id) on delete set null,
  script_title text not null check (length(trim(script_title)) between 1 and 120),
  about text not null default '' check (length(about) <= 1000),
  -- Private: the host and confirmed readers only.
  sides text not null default '' check (length(sides) <= 20000),
  sides_link text check (sides_link is null or (substr(sides_link, 1, 8) = 'https://' and length(sides_link) <= 300)),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create table if not exists table_read_roles (
  id text primary key,
  event_id text not null references table_reads (event_id) on delete cascade,
  position integer not null default 0,
  name text not null check (length(trim(name)) between 1 and 60),
  about text not null default '' check (length(about) <= 300),
  seats integer not null default 1 check (seats between 1 and 10)
);
create index if not exists table_read_roles_event on table_read_roles (event_id, position);

create table if not exists table_read_signups (
  role_id text not null references table_read_roles (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  status text not null default 'asked' check (status in ('asked', 'confirmed', 'declined')),
  note text not null default '' check (length(note) <= 300),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at text,
  primary key (role_id, profile_id)
);
create index if not exists table_read_signups_member on table_read_signups (profile_id);
