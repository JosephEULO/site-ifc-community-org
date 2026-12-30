-- resume_builder (TALENT-001; docs/collective-plus/modules/13-resume-builder). Its one table: each member's résumé
-- choices. The résumé itself is built from the profile when it is read; nothing from the profile is copied here. The
-- switch resume_builder starts off (a kit switch with no row reads off), so nothing here is read until the Super Admin
-- turns it on.
--
-- Contact details are only what the member types here for the résumé (none by default); the location shows only when
-- they tick it. share_token is set only while they share a link, and cleared when they stop. Safe to run more than once.
create table if not exists resume_settings (
  profile_id text primary key references profiles (id) on delete cascade,
  layout text not null default 'actor' check (layout in ('actor', 'crew')),
  sections text not null default '[]' check (json_valid(sections) and json_type(sections) = 'array'),
  training text not null default '[]' check (json_valid(training) and json_type(training) = 'array'),
  contact_email text not null default '' check (length(contact_email) <= 120),
  contact_phone text not null default '' check (length(contact_phone) <= 40),
  website text not null default '' check (website = '' or (substr(website, 1, 8) = 'https://' and length(website) <= 300)),
  show_location integer not null default 0 check (show_location in (0, 1)),
  show_headshot integer not null default 1 check (show_headshot in (0, 1)),
  paper text not null default 'letter' check (paper in ('letter', 'a4')),
  share_token text unique check (share_token is null or length(share_token) between 20 and 64),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
