-- Phase 2: more Live providers (Joey, 2026-11-14: "change it from Agora to Zoom or to whatever"; "I want to be able to
-- play it in the site"). Admin, Live now picks one of four for Live from the camera:
--
--   cloudflare_stream  Cloudflare Stream Live (the default), as before
--   agora              Agora, as before
--   zoom               the Zoom Video SDK: the host broadcasts (role 1), viewers watch (role 0), with short-lived
--                      signatures the live-pass function makes; keys ZOOM_VIDEO_SDK_KEY and ZOOM_VIDEO_SDK_SECRET
--   other              no keys: the host pastes an https link. A link on the fixed embed list plays inside the page as
--                      before; an HLS stream (.m3u8) or a video file plays in the page's own video player; anything
--                      else gets a "Join live" button (no unknown site is ever framed inside the page).
--
-- Zoom meeting and webinar links (the existing "join" sessions) can also play inside the page through the Zoom Meeting
-- SDK: members join as attendees only, with signatures from the live-pass function; keys ZOOM_MEETING_SDK_KEY and
-- ZOOM_MEETING_SDK_SECRET. Nothing changes for who may host or watch: the same people as before, and only people who can
-- see the Space ever get a pass or read a link.
--
-- Meetings (section 3): group video inside the page on the Zoom Video SDK. A Space's moderators, community moderators or
-- the Super Admin start or schedule one in a Space; members with Live's tier who can see the Space join on video, up to
-- the participant cap (10 by default). Off until the Super Admin switches meetings on.

-- 1. The provider choice and the kinds of session ---------------------------------------------------------------------

alter table public.live_settings drop constraint live_settings_camera_provider_check;
alter table public.live_settings add constraint live_settings_camera_provider_check check (camera_provider in ('cloudflare_stream', 'agora', 'zoom', 'other'));

alter table public.live_sessions drop constraint provider_by_kind;
alter table public.live_sessions add constraint provider_by_kind check (
  (kind = 'embed' and provider in ('youtube', 'vimeo', 'facebook', 'twitch', 'streamyard', 'hls', 'video'))
  or (kind = 'join' and provider in ('zoom', 'riverside', 'meet', 'other'))
  or (kind = 'camera' and provider in ('cloudflare_stream', 'agora', 'zoom')));

-- A link for the "other" provider: https only, a real host name (no user name or password in it, no bare IP address),
-- no spaces, quotes or angle brackets, at most 500 characters. A stream (.m3u8) or a video file plays in the page;
-- anything else is a link people open.
create function private.other_live_link(raw text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare u text := btrim(coalesce(raw, '')); path text;
begin
  if char_length(u) > 500
     or u !~ '^https://([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}(:[0-9]{2,5})?(/[^[:space:][:cntrl:]<>"''`\\]*)?$' then
    return null;
  end if;
  path := lower(split_part(split_part(u, '#', 1), '?', 1));
  if path ~ '\.m3u8$' then return array['embed', 'hls', u]; end if;
  if path ~ '\.(mp4|webm|m4v|mov)$' then return array['embed', 'video', u]; end if;
  return array['join', 'other', u];
end $$;

-- Go live. As milestone 9b, plus: with the "other" provider, camera Live means a link the host pastes.
create or replace function public.start_live_session(space uuid, kind text, link text, title text, description text default '', event uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mode text := start_live_session.kind;
  parsed text[];
  l public.live_settings;
  id_out uuid;
  t text := btrim(coalesce(title, ''));
begin
  if me is null then raise exception 'Sign in to go live.'; end if;
  if mode not in ('link', 'camera', 'other') then raise exception 'Choose a link or the camera.'; end if;
  select * into l from public.live_settings;
  if mode = 'camera' and l.camera_provider = 'other' then mode := 'other'; end if;
  if not private.can_go_live(space, case when mode in ('camera', 'other') then 'camera' else 'embed' end) then
    raise exception 'Only the Super Admin, community moderators and this Space''s moderators can go live here.';
  end if;
  if char_length(t) not between 3 and 120 then raise exception 'Give the session a title of 3 to 120 characters.'; end if;
  if exists (select 1 from public.live_sessions s where s.host_id = me and s.status = 'live') then
    raise exception 'You''re already live. End that session first.';
  end if;
  if event is not null and not exists (select 1 from public.events e where e.id = event and (e.space_id = space or e.space_id is null)) then
    raise exception 'That event isn''t in this Space.';
  end if;
  if mode = 'camera' then
    if not l.camera_on then raise exception 'Live from the camera isn''t connected yet.'; end if;
    if private.camera_minutes_this_month() >= l.monthly_minute_ceiling then
      raise exception 'This month''s camera Live minutes are used up. Embedded Live still works.';
    end if;
    insert into public.live_sessions (space_id, host_id, event_id, kind, provider, title, description)
      values (space, me, event, 'camera', l.camera_provider, t, left(btrim(coalesce(description, '')), 1000)) returning live_sessions.id into id_out;
    insert into public.live_session_links (session_id, url) values (id_out, null);
  else
    if mode = 'other' then
      if not l.camera_on or l.camera_provider <> 'other' then raise exception 'Live from another link isn''t switched on.'; end if;
      parsed := coalesce(private.live_link(link), private.other_live_link(link));
      if parsed is null then raise exception 'Paste an https link to the stream or meeting.'; end if;
    else
      parsed := private.live_link(link);
      if parsed is null then
        raise exception 'Paste a YouTube, Facebook, Twitch, Vimeo or StreamYard link, or a Zoom, Riverside or Google Meet link.';
      end if;
    end if;
    insert into public.live_sessions (space_id, host_id, event_id, kind, provider, title, description)
      values (space, me, event, parsed[1], parsed[2], t, left(btrim(coalesce(description, '')), 1000)) returning live_sessions.id into id_out;
    insert into public.live_session_links (session_id, url) values (id_out, parsed[3]);
  end if;
  -- "Live now" to the Space's members, under their notification settings.
  insert into public.notifications (profile_id, kind, actor_id, space_id, link)
    select m.profile_id, 'live_now', me, space, '/live/' || id_out::text from public.space_members m
    join public.profiles p on p.id = m.profile_id
    where m.space_id = space and m.profile_id <> me and p.deleted_at is null and p.trashed_at is null and not p.is_ai
      and private.wants_notice(m.profile_id, 'live_now');
  perform private.write_audit_about('live', 'Went live: ' || t, 'space', space::text, null, jsonb_build_object('session', id_out, 'kind', mode));
  return id_out;
end $$;

-- For a pass (the live-pass function): host or viewer of a camera session, or a viewer (attendee) of a Zoom meeting link
-- played in the page. Null for anyone who can't watch.
create or replace function public.live_pass_role(session uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.live_sessions s where s.id = session and s.kind = 'camera' and s.status = 'live') then
      case when exists (select 1 from public.live_sessions s where s.id = session and s.host_id = auth.uid()) then 'host'
           when private.can_watch_live(session) then 'viewer' end
    when exists (select 1 from public.live_sessions s where s.id = session and s.kind = 'join' and s.provider = 'zoom' and s.status = 'live')
      and (private.can_watch_live(session) or exists (select 1 from public.live_sessions s where s.id = session and s.host_id = auth.uid())) then 'viewer'
    else null end
$$;

-- 2. Zoom's keys in Admin, API keys ------------------------------------------------------------------------------------

alter table public.api_keys drop constraint api_keys_service_check;
alter table public.api_keys add constraint api_keys_service_check check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend', 'custom'));
alter table public.integration_checks drop constraint integration_checks_service_check;
alter table public.integration_checks add constraint integration_checks_service_check check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend'));

create or replace function private.api_key_rule(key_name text) returns table (service text, pattern text, problem text)
language sql immutable set search_path = '' as $$
  select r.service, r.pattern, r.problem from (values
    ('ANTHROPIC_API_KEY', 'anthropic', '^sk-ant-[A-Za-z0-9_-]{20,250}$', 'A Claude API key starts with sk-ant-.'),
    ('CLOUDFLARE_ACCOUNT_ID', 'cloudflare_stream', '^[a-f0-9]{32}$', 'The Cloudflare account ID is 32 letters and digits (a to f, 0 to 9).'),
    ('CLOUDFLARE_STREAM_API_TOKEN', 'cloudflare_stream', '^[A-Za-z0-9_-]{30,200}$', 'Paste the Stream API token as Cloudflare shows it.'),
    ('CLOUDFLARE_STREAM_KEY_ID', 'cloudflare_stream', '^[a-f0-9]{32}$', 'The signing key ID is 32 letters and digits (a to f, 0 to 9).'),
    ('CLOUDFLARE_STREAM_KEY_JWK', 'cloudflare_stream', '^[A-Za-z0-9+/=]{100,}$', 'Paste the signing key''s "jwk" value (a long base64 text).'),
    ('CLOUDFLARE_STREAM_CUSTOMER_CODE', 'cloudflare_stream', '^[a-z0-9]{6,64}$', 'The customer code is the part after customer- in Stream''s playback addresses.'),
    ('AGORA_APP_ID', 'agora', '^[0-9a-fA-F]{32}$', 'The Agora App ID is 32 letters and digits.'),
    ('AGORA_APP_CERTIFICATE', 'agora', '^[0-9a-fA-F]{32}$', 'The Agora App Certificate is 32 letters and digits.'),
    ('ZOOM_VIDEO_SDK_KEY', 'zoom', '^[A-Za-z0-9_-]{16,64}$', 'The Zoom Video SDK key is 16 to 64 letters and digits, from the Video SDK app.'),
    ('ZOOM_VIDEO_SDK_SECRET', 'zoom', '^[A-Za-z0-9_-]{24,128}$', 'The Zoom Video SDK secret is 24 to 128 letters and digits, from the Video SDK app.'),
    ('ZOOM_MEETING_SDK_KEY', 'zoom', '^[A-Za-z0-9_-]{16,64}$', 'The Zoom Meeting SDK client ID is 16 to 64 letters and digits, from the Meeting SDK app.'),
    ('ZOOM_MEETING_SDK_SECRET', 'zoom', '^[A-Za-z0-9_-]{24,128}$', 'The Zoom Meeting SDK client secret is 24 to 128 letters and digits, from the Meeting SDK app.'),
    ('OPENAI_API_KEY', 'openai', '^sk-[A-Za-z0-9_-]{20,250}$', 'An OpenAI API key starts with sk-.'),
    ('GEMINI_API_KEY', 'gemini', '^AIza[0-9A-Za-z_-]{35}$', 'A Gemini API key starts with AIza and is 39 characters long.'),
    ('RESEND_API_KEY', 'resend', '^re_[A-Za-z0-9_]{10,200}$', 'A Resend API key starts with re_.'),
    ('EMAIL_FROM', 'resend', '^([^<>@]{1,80} <)?[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}>?$', 'Write the sender like Indie Film Lab <lab@theindiefilmcollective.org>.'),
    ('EMAIL_REPLY_TO', 'resend', '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$', 'The reply-to is one email address.')
  ) as r (name, service, pattern, problem)
  where r.name = key_name
$$;

-- 3. Meetings: group video in a Space ------------------------------------------------------------------------------------

alter table public.live_settings
  add column meetings_on boolean not null default false,
  add column meeting_participant_cap int not null default 10 check (meeting_participant_cap between 2 and 200);

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  host_id uuid references public.profiles (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  starts_at timestamptz not null default now(),
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended')),
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  constraint meeting_ended_when_over check ((status = 'ended') = (ended_at is not null)),
  constraint meeting_started_when_live check (status = 'scheduled' or started_at is not null)
);
create index meetings_by_space on public.meetings (space_id, starts_at desc);

-- Who is in a meeting now: a row per member, kept fresh while their pass is renewed.
create table public.meeting_participants (
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (meeting_id, profile_id)
);

alter table public.meetings enable row level security;
alter table public.meeting_participants enable row level security;
-- Members who can see the Space see its meetings (never visitors or AI accounts); you see your own participation.
create policy "members see meetings in Spaces they can see" on public.meetings for select
  using (auth.uid() is not null and private.live_on() and not private.is_ai_account(auth.uid()) and private.can_see_space(space_id));
create policy "you see your own meeting rows" on public.meeting_participants for select using (profile_id = auth.uid());

create function private.can_host_meeting(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select l.meetings_on from public.live_settings l) and private.can_go_live(space, 'embed')
$$;

-- Who may join: signed in, active, not AI, able to see the Space, and Live's tier (or the meeting's host or a moderator).
create function private.can_join_meeting(meeting uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and private.live_on() and not private.is_ai_account(auth.uid()) and private.is_active_member(auth.uid())
    and (select l.meetings_on from public.live_settings l)
    and exists (select 1 from public.meetings m where m.id = meeting and m.status = 'live' and private.can_see_space(m.space_id)
      and (private.module_access_for(auth.uid(), 'live') = 'full' or m.host_id = auth.uid() or private.can_moderate_space(m.space_id)))
$$;

-- Start now (starts_at null) or schedule one for later.
create function public.schedule_meeting(space uuid, title text, description text default '', starts_at timestamptz default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t text := btrim(coalesce(title, '')); id_out uuid; now_ boolean := schedule_meeting.starts_at is null;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not (select l.meetings_on from public.live_settings l) then raise exception 'Meetings aren''t switched on.'; end if;
  if not private.can_host_meeting(space) then raise exception 'Only the Super Admin, community moderators and this Space''s moderators can start meetings here.'; end if;
  if char_length(t) not between 3 and 120 then raise exception 'Give the meeting a title of 3 to 120 characters.'; end if;
  if char_length(coalesce(description, '')) > 1000 then raise exception 'Keep the description to 1,000 characters.'; end if;
  if not now_ and (schedule_meeting.starts_at < now() - interval '5 minutes' or schedule_meeting.starts_at > now() + interval '1 year') then
    raise exception 'Choose a time from now to a year ahead.';
  end if;
  insert into public.meetings (space_id, host_id, title, description, starts_at, status, started_at)
    values (space, auth.uid(), t, coalesce(description, ''), coalesce(schedule_meeting.starts_at, now()), case when now_ then 'live' else 'scheduled' end, case when now_ then now() end)
    returning id into id_out;
  perform private.write_audit_about('live', case when now_ then 'Started a meeting: ' else 'Scheduled a meeting: ' end || t, 'space', space::text, null, jsonb_build_object('meeting', id_out));
  return id_out;
end $$;

create function public.start_meeting(meeting uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.meetings;
begin
  select * into m from public.meetings x where x.id = meeting for update;
  if m.id is null then raise exception 'That meeting isn''t here.'; end if;
  if m.host_id is distinct from auth.uid() and not private.can_moderate_space(m.space_id) then raise exception 'Only the host or a moderator can start this meeting.'; end if;
  if not (select l.meetings_on from public.live_settings l) then raise exception 'Meetings aren''t switched on.'; end if;
  if m.status = 'scheduled' then update public.meetings set status = 'live', started_at = now() where id = m.id; end if;
end $$;

create function public.end_meeting(meeting uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.meetings;
begin
  select * into m from public.meetings x where x.id = meeting for update;
  if m.id is null then raise exception 'That meeting isn''t here.'; end if;
  if m.host_id is distinct from auth.uid() and not private.can_moderate_space(m.space_id) then raise exception 'Only the host or a moderator can end this meeting.'; end if;
  if m.status <> 'ended' then
    update public.meetings set status = 'ended', ended_at = now(), started_at = coalesce(started_at, now()) where id = m.id;
    update public.meeting_participants set left_at = now() where meeting_id = m.id and left_at is null;
    perform private.write_audit_about('live', 'Ended a meeting: ' || m.title, 'space', m.space_id::text, null, jsonb_build_object('meeting', m.id));
  end if;
end $$;

-- Join (or renew a pass for) a live meeting, up to the participant cap. Answers the Zoom role: host or participant.
create function public.meeting_join(meeting uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m public.meetings; cap int := (select l.meeting_participant_cap from public.live_settings l);
begin
  if not private.can_join_meeting(meeting) then raise exception 'You can''t join this meeting.'; end if;
  select * into m from public.meetings x where x.id = meeting;
  if not exists (select 1 from public.meeting_participants p where p.meeting_id = meeting and p.profile_id = me and p.left_at is null)
     and (select count(*) from public.meeting_participants p where p.meeting_id = meeting and p.left_at is null
          and p.last_seen_at > now() - interval '35 minutes') >= cap then
    raise exception 'This meeting is full (% people at most).', cap;
  end if;
  insert into public.meeting_participants (meeting_id, profile_id) values (meeting, me)
    on conflict on constraint meeting_participants_pkey do update set last_seen_at = now(), left_at = null;
  return case when m.host_id = me then 'host' else 'participant' end;
end $$;

create function public.meeting_leave(meeting uuid) returns void
language sql security definer set search_path = '' as $$
  update public.meeting_participants set left_at = now() where meeting_id = meeting and profile_id = auth.uid()
$$;

-- What the screens need: may I start meetings here, are they on, the cap, and who is in each live meeting (a count).
create function public.meeting_access(space uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'meetingsOn', (select l.meetings_on from public.live_settings l),
    'canHost', space is not null and private.can_host_meeting(space),
    'participantCap', (select l.meeting_participant_cap from public.live_settings l),
    'canJoinTier', auth.uid() is not null and private.module_access_for(auth.uid(), 'live') = 'full')
$$;

create function public.meeting_counts(space uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(m.id, (select count(*) from public.meeting_participants p where p.meeting_id = m.id and p.left_at is null
      and p.last_seen_at > now() - interval '35 minutes')), '{}'::jsonb)
  from public.meetings m where m.space_id = space and m.status = 'live' and auth.uid() is not null and private.can_see_space(space)
$$;

create or replace function public.save_live_settings(settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare before_row jsonb;
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin changes Live settings.'; end if;
  select to_jsonb(l) - 'updated_at' - 'updated_by' - 'id' into before_row from public.live_settings l;
  update public.live_settings set
    camera_hosts = coalesce(settings->>'cameraHosts', camera_hosts),
    camera_provider = coalesce(settings->>'cameraProvider', camera_provider),
    camera_on = coalesce((settings->>'cameraOn')::boolean, camera_on),
    monthly_minute_ceiling = coalesce((settings->>'monthlyMinuteCeiling')::int, monthly_minute_ceiling),
    warn_at_percent = coalesce((settings->>'warnAtPercent')::int, warn_at_percent),
    replay_retention_days = case when settings ? 'replayRetentionDays' then (settings->>'replayRetentionDays')::int else replay_retention_days end,
    meetings_on = coalesce((settings->>'meetingsOn')::boolean, meetings_on),
    meeting_participant_cap = coalesce((settings->>'meetingParticipantCap')::int, meeting_participant_cap),
    updated_at = now(), updated_by = auth.uid();
  perform private.write_audit_about('live', 'Changed Live settings', null, null, before_row,
    (select to_jsonb(l) - 'updated_at' - 'updated_by' - 'id' from public.live_settings l));
end $$;

-- Deleting an account takes it out of meetings.
create function private.forget_meetings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then delete from public.meeting_participants where profile_id = new.id; end if;
  return new;
end $$;
create trigger forget_meetings after update of deleted_at on public.profiles for each row execute function private.forget_meetings();

-- 4. Grants ---------------------------------------------------------------------------------------------------------------

revoke all on public.meetings, public.meeting_participants from anon, authenticated, service_role;
grant select on public.meetings, public.meeting_participants to authenticated;
grant all on public.meetings, public.meeting_participants to service_role;
revoke execute on function private.other_live_link(text), private.can_host_meeting(uuid), private.can_join_meeting(uuid), private.forget_meetings()
  from public, anon, authenticated;
revoke execute on function public.schedule_meeting(uuid, text, text, timestamptz), public.start_meeting(uuid), public.end_meeting(uuid),
  public.meeting_join(uuid), public.meeting_leave(uuid), public.meeting_access(uuid), public.meeting_counts(uuid) from public, anon, authenticated;
grant execute on function public.schedule_meeting(uuid, text, text, timestamptz), public.start_meeting(uuid), public.end_meeting(uuid),
  public.meeting_join(uuid), public.meeting_leave(uuid), public.meeting_access(uuid), public.meeting_counts(uuid) to authenticated;
grant execute on function private.can_host_meeting(uuid), private.can_join_meeting(uuid) to service_role;
