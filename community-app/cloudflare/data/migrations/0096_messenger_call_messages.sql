-- messenger_call_messages (MSG-007; owner, Dec 22, 2026: "Can we allow something to leave a message either video or audio
-- when someone doesnt answer?"). Off until the Super Admin turns it on; a missing row reads off (moduleGate.js SEEDED_OFF).
insert or ignore into community_modules (id, enabled) values ('messenger_call_messages', 0);

-- The recording a direct message carries. The file is in the private media bucket at call-messages/{path}; the row goes with
-- its message. One row per file, so a file can't be sent twice.
create table if not exists direct_message_clips (
  message_id text primary key references direct_messages (id) on delete cascade,
  path text not null unique,
  kind text not null check (kind in ('voice', 'video')),
  ms integer not null,
  bytes integer not null,
  width integer,
  height integer
);
