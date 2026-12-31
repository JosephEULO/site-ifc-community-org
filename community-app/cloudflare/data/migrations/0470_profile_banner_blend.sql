-- profile_banner_blend (the blended member banner; BANNER-001). Its own one table: whether a member shows their
-- connections. No row means shown, the owner's choice on Dec 31, 2026 ("show all faces"). The switch starts off (a kit
-- switch with no row reads off), so nothing here is read until the Super Admin turns it on. Safe to run more than once.
create table if not exists profile_banner_blend_settings (
  profile_id text primary key references profiles (id) on delete cascade,
  show_connections integer not null default 1 check (show_connections in (0, 1)),
  updated_at text not null
);
