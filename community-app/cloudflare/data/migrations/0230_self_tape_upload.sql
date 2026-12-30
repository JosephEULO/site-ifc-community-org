-- self_tape_upload (CAST-001; docs/collective-plus/modules/10-self-tape-uploads): a casting applicant's uploaded self-tape.
-- Its own two tables. The switch starts off (a kit switch with no row reads off), so nothing here is read until the Super
-- Admin turns it on. Safe to run more than once.
--
-- One row per application. The video itself is in the MEDIA bucket under self-tapes/<call>/<application>/<file>, private:
-- only the applicant, the call's poster and the Super Admin get it, through a play link that works for ten minutes. No
-- foreign keys on purpose: when an application, a call or an account goes, the row stays until the daily job has removed
-- the video too, then it is marked removed (with why). Removed rows keep no file.
create table if not exists self_tapes (
  application_id text primary key,
  call_id text not null,
  profile_id text not null,
  object_key text,
  content_type text not null check (content_type in ('video/mp4', 'video/quicktime', 'video/webm')),
  size_bytes integer not null check (size_bytes > 0),
  uploaded_at text not null,
  removed_at text,
  removed_why text check (removed_why is null or removed_why in ('kept_90_days', 'applicant', 'staff', 'withdrawn', 'gone'))
);
create index if not exists self_tapes_call on self_tapes (call_id);
create index if not exists self_tapes_kept on self_tapes (call_id) where removed_at is null;

-- A play link: one viewer, one tape, ten minutes. Only a hash of the link's secret is kept.
create table if not exists self_tape_plays (
  token_hash text primary key,
  application_id text not null,
  viewer_id text not null,
  expires_at text not null
);
create index if not exists self_tape_plays_expires on self_tape_plays (expires_at);
