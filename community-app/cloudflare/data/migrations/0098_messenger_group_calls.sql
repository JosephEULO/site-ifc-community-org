-- messenger_group_calls (MSG-003; owner, Dec 22, 2026: "Can you allow inviting more that one person to the call, audio or
-- video call"). Off until the Super Admin turns it on; a missing row reads off (moduleGate.js SEEDED_OFF). Only new tables:
-- one-to-one calls (0097) are not changed and never read these.
insert or ignore into community_modules (id, enabled) values ('messenger_group_calls', 0);

-- Who is in a group call and who is being rung for it. A call has rows here only once somebody has pressed Add people.
-- Nothing about what was said or shown is stored: only who was asked by whom, and when they joined and left.
create table if not exists messenger_call_people (
  call_id text not null references messenger_calls (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  invited_by text references profiles (id) on delete set null,
  status text not null check (status in ('ringing', 'in', 'declined', 'missed', 'left')),
  muted integer not null default 0 check (muted in (0, 1)),
  camera_off integer not null default 0 check (camera_off in (0, 1)),
  rung_at text not null,
  joined_at text,
  left_at text,
  primary key (call_id, profile_id)
);
create index if not exists messenger_call_people_person on messenger_call_people (profile_id, status);

-- Each time somebody was rung for a group call, only to stop repeated ringing. Rows older than a day are deleted.
create table if not exists messenger_call_invites (
  id text primary key,
  call_id text not null references messenger_calls (id) on delete cascade,
  inviter_id text not null references profiles (id) on delete cascade,
  invitee_id text not null references profiles (id) on delete cascade,
  created_at text not null
);
create index if not exists messenger_call_invites_inviter on messenger_call_invites (inviter_id, created_at);
create index if not exists messenger_call_invites_invitee on messenger_call_invites (invitee_id, created_at);
