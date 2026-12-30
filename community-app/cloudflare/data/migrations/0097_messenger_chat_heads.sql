-- messenger_chat_heads (MSG-001; owner, Dec 17, 2026: docked chats that work like Messenger chat heads, with one-to-one
-- voice and video calls that ring the other member). Off until the Super Admin turns it on; a missing row reads off
-- (moduleGate.js SEEDED_OFF), so nothing below is read before this migration has run.
insert or ignore into community_modules (id, enabled) values ('messenger_chat_heads', 0);

-- One row per call between two members. Nothing about what was said or shown is stored, and nothing is recorded (R-003):
-- only who called whom, voice or video, and when it rang, was answered and ended.
create table if not exists messenger_calls (
  id text primary key,
  caller_id text not null references profiles (id) on delete cascade,
  callee_id text not null references profiles (id) on delete cascade,
  kind text not null check (kind in ('voice', 'video')),
  status text not null default 'ringing' check (status in ('ringing', 'accepted', 'declined', 'missed', 'cancelled', 'ended')),
  created_at text not null,
  answered_at text,
  ended_at text
);
create index if not exists messenger_calls_callee on messenger_calls (callee_id, status);
create index if not exists messenger_calls_caller on messenger_calls (caller_id, status);

-- Each person's Cloudflare Realtime sessions for an answered call (the same idea as meeting_rtc), forgotten when it ends.
create table if not exists messenger_call_rtc (
  call_id text not null references messenger_calls (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  publish_session text not null,
  receive_session text not null,
  tracks text not null default '[]',
  receiving_video text not null default '[]',
  last_usage_at text not null,
  last_beat_at text not null,
  primary key (call_id, profile_id)
);

-- When a member last had the app open, for "Active 3h ago" in a chat window. Written at most once a minute, only while the
-- switch is on, and shown only to someone they already have a conversation with, and only when "Show when I'm online" is on.
create table if not exists messenger_last_active (
  profile_id text primary key references profiles (id) on delete cascade,
  last_active_at text not null
);
