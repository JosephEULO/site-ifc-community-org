-- indiemdb_profile (INDIEMDB-001, Collective+ module 15): a member's choice to publish their credits on IndieMDb. One row
-- per member who has chosen; no row means not published. Turning the switch off hides the pages and keeps these rows.
-- Safe to run before the switch is on and safe to run twice.
create table if not exists indiemdb_profile_publish (
  profile_id text primary key references profiles (id) on delete cascade,
  published integer not null default 0 check (published in (0, 1)),
  show_headshots integer not null default 1 check (show_headshots in (0, 1)),
  show_reels integer not null default 1 check (show_reels in (0, 1)),
  published_at text,
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
