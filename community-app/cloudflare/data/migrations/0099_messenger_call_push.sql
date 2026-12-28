-- messenger_call_push (MSG-008; owner, Dec 22, 2026: "Lets set up OneSignal,"): "X is calling you" on the phone or browser
-- of a member whose app is closed. Off until the Super Admin turns it on; a missing row reads off (moduleGate.js SEEDED_OFF).
insert or ignore into community_modules (id, enabled) values ('messenger_call_push', 0);

-- One row for each time somebody was rung who could get a push: whether the app itself rang (seen), whether a push went out,
-- and when it was settled (answered, or "Missed call" sent). No names or words. Rows older than a day are deleted.
create table if not exists messenger_call_pushes (
  id text primary key,
  call_id text not null references messenger_calls (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  caller_id text not null references profiles (id) on delete cascade,
  rung_at text not null,
  seen_at text,
  sent_at text,
  closed_at text
);
create index if not exists messenger_call_pushes_open on messenger_call_pushes (closed_at, rung_at);
create index if not exists messenger_call_pushes_person on messenger_call_pushes (profile_id, caller_id, rung_at);

-- Members who turned call notifications off in Settings. No row: on, for those who have phone and browser notifications on.
create table if not exists messenger_call_push_off (
  profile_id text primary key references profiles (id) on delete cascade,
  created_at text not null
);
