-- profile_photos (photos on a member's profile; PHOTOS-001). Two new tables of its own; nothing existing changes. The
-- switch starts off (a kit switch with no row reads off), so nothing here is read until the Super Admin turns it on.
-- Safe to run more than once.
--
-- path: the file in the portfolio folder of the media storage, {profile_id}/{file}.webp. One photo per file.
-- visible_to: 'everyone' = anyone who can see the profile, 'members' = signed-in members, 'me' = only the member.
-- hidden_at: a moderator hid it after a report. The member still sees it, marked; nobody else but the team does.
create table if not exists profile_photos (
  id text primary key,
  profile_id text not null references profiles (id) on delete cascade,
  path text not null unique,
  collection text not null check (collection in ('headshots', 'stills', 'on_set')),
  description text not null default '' check (length(description) <= 300),
  visible_to text not null check (visible_to in ('everyone', 'members', 'me')),
  position integer not null default 0,
  hidden_at text,
  created_at text not null,
  updated_at text not null
);
create index if not exists profile_photos_profile on profile_photos (profile_id, position);

-- One report per member and photo. When the photo is removed for good the reports stay, closed, without the photo:
-- whose photo it was, the reason and the note.
create table if not exists profile_photo_reports (
  id text primary key,
  photo_id text references profile_photos (id) on delete set null,
  owner_id text not null references profiles (id) on delete cascade,
  reporter_id text not null references profiles (id) on delete cascade,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'other')),
  note text not null default '' check (length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed', 'removed')),
  created_at text not null,
  resolved_at text,
  resolved_by text references profiles (id) on delete set null,
  unique (photo_id, reporter_id)
);
create index if not exists profile_photo_reports_open on profile_photo_reports (status, created_at);
