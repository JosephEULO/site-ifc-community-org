-- Front site settings (SQLite version of SQL files 70 and 71). Missing section = on; hero {} = the front site's own header.
insert or ignore into community_modules (id, enabled) values ('front_site', 1);

create table if not exists front_site_settings (
  key text primary key,
  sections text not null default '{}' check (json_valid(sections) and json_type(sections) = 'object'),
  hero text not null default '{}' check (json_valid(hero) and json_type(hero) = 'object'),
  updated_at text default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by text references profiles (id) on delete set null
);
insert or ignore into front_site_settings (key, sections) values
  ('front-site', '{"about":true,"how":true,"lab":true,"events":true,"community":true,"preview":true,"join":true}');
