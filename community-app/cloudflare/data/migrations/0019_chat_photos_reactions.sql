-- Docked desktop chat extras (Joey, Nov 28, 2026: "Build it", from the preview with photos, reactions and a seen photo).
-- Photos in direct messages: the image is uploaded like a post image (post-images/{member}/{file}.webp, 10 MB cap,
-- images only) and the message keeps its path. Reactions: one per member per message. The "seen" photo needs no table
-- (conversation_members.last_read_at). Each has its own switch, off to start (the Worker also reads a missing row as
-- off). Run this before switching chat_photos or message_reactions on.
alter table direct_messages add column image_path text;
alter table direct_messages add column image_width integer;
alter table direct_messages add column image_height integer;

create table if not exists direct_message_reactions (
  message_id text not null,
  profile_id text not null,
  emoji text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (message_id, profile_id),
  foreign key (message_id) references direct_messages (id) on delete cascade,
  foreign key (profile_id) references profiles (id) on delete cascade
);

insert or ignore into community_modules (id, enabled) values ('chat_photos', 0), ('message_reactions', 0), ('read_receipts', 0);
