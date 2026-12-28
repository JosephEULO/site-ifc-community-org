-- Room features (Joey, Nov 29, 2026: "Can you do all of this", about the 8 new Room features he previewed). Each feature
-- has its own per-Room switch in space_modules; for these 8 a missing row means off (src/modules/roomFeatures.js), so
-- nothing changes in any Room until a Super Admin switches it on in Admin > Modules > Per Room.

-- Pinned Welcome: a note the Room's moderators pin at the top of the Room. Null: none.
alter table spaces add column welcome_body text;

-- Casting & Jobs: the job departments this Room cares about, as a JSON list of the job board's department names, plus
-- "Cast" for casting calls. Null: none chosen yet, so the tab shows nothing until the moderators pick some.
alter table spaces add column job_departments text check (job_departments is null or json_valid(job_departments));

-- Challenges: a challenge can belong to one Room. Null: a community-wide challenge, as every challenge is today.
alter table challenges add column space_id text references spaces (id) on delete set null;

-- Room Chat: one group chat per Room, kept apart from the Lounge chat so neither can show the other's messages.
create table if not exists room_chat_messages (
  id text not null primary key,
  space_id text not null references spaces (id) on delete cascade,
  author_id text references profiles (id) on delete set null,
  body text not null,
  lang text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  hidden_at text,
  hidden_by text
);
create index if not exists room_chat_messages_space_created on room_chat_messages (space_id, created_at);
create index if not exists room_chat_messages_author_created on room_chat_messages (author_id, created_at);
