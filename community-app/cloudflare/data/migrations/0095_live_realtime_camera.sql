-- LIVE-004 (owner, Dec 22, 2026: "Use the free service, and YouTube, and Riverside options"): Live from the camera over
-- Cloudflare Realtime. Additive. live_settings.camera_provider may now also be 'cloudflare_realtime'; nothing selects it
-- here, so Live works as before until the Super Admin picks it.
-- Live's own monthly limit in GB, inside realtime_monthly_gb_cap, and the most people watching one session at a time.
alter table live_settings add column live_monthly_gb_cap real not null default 400;
alter table live_settings add column live_viewer_limit integer not null default 100;
-- Live's part of stream_minutes (which stays the total for calls, Meetings and Live), and when its 80 percent notice went out.
alter table realtime_usage add column live_stream_minutes real not null default 0;
alter table realtime_usage add column live_warned_at text;
-- What the host sends. stream goes up each time the host connects again, so viewers know to connect again too.
create table if not exists live_rtc_streams (
  session_id text primary key references live_sessions (id) on delete cascade,
  publish_session text,
  tracks text not null default '[]',
  mids text not null default '[]',
  stream integer not null default 0,
  counted_until text not null
);
-- One seat per member watching. Their video counts from counted_until, or since if later, to their last sign of life.
create table if not exists live_rtc_viewers (
  session_id text not null references live_sessions (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  receive_session text,
  mids text not null default '[]',
  video_mids text not null default '[]',
  stream integer not null default 0,
  since text not null,
  last_beat_at text not null,
  primary key (session_id, profile_id)
);
