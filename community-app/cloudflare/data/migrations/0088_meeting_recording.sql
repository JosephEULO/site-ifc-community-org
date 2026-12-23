-- meeting_recording (REC-001; owner, Dec 22, 2026: "Meetings only"). Off until the Super Admin turns it on; a missing row reads
-- off (moduleGate.js SEEDED_OFF), so nothing below is read before this migration has run. Calls between members (0097) are
-- never recorded and have no part in this.
insert or ignore into community_modules (id, enabled) values ('meeting_recording', 0);

-- One row for each time a host asks to record a meeting. asking: waiting for everyone. recording: everyone agreed.
-- ended: stopped, its last part still arriving. ready: can be watched. none: nothing was kept.
create table if not exists meeting_recordings (
  id text primary key,
  meeting_id text references meetings (id) on delete set null,
  host_id text not null references profiles (id) on delete cascade,
  title text not null,
  status text not null check (status in ('asking', 'recording', 'ended', 'ready', 'none')),
  reason text,
  asked_at text not null,
  started_at text,
  ended_at text,
  type text,
  path text unique,
  upload_id text,
  parts text not null default '[]',
  bytes integer not null default 0,
  expires_at text
);
create unique index if not exists meeting_recordings_active on meeting_recordings (meeting_id) where status in ('asking', 'recording');
create index if not exists meeting_recordings_host on meeting_recordings (host_id);
create index if not exists meeting_recordings_status on meeting_recordings (status);

-- What each person answered, and when. told_at: when their page first showed the REC sign, so they were in the recording.
create table if not exists meeting_recording_people (
  recording_id text not null references meeting_recordings (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  answer text not null check (answer in ('agreed', 'declined', 'withdrew')),
  answered_at text not null,
  told_at text,
  primary key (recording_id, profile_id)
);
create index if not exists meeting_recording_people_profile on meeting_recording_people (profile_id);
