-- Delete notifications and messages (Joey, Nov 28, 2026: "Allow members to delete notifications and messages").
-- Deleting a notification removes the member's own row (no table change). Deleting a message or a whole conversation is
-- for yourself only: the other person keeps their copy, so it's recorded per member here instead of removing rows.
-- The switch starts off (the Worker also reads a missing row as off). Run this before deploying the Worker that reads it.
alter table conversation_members add column cleared_at text;

create table if not exists direct_message_hides (
  profile_id text not null,
  message_id text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (profile_id, message_id),
  foreign key (profile_id) references profiles (id) on delete cascade,
  foreign key (message_id) references direct_messages (id) on delete cascade
);

insert or ignore into community_modules (id, enabled) values ('delete_notifications_messages', 0);
