-- Cloudflare Realtime for Meetings (Joey, 2026-11-16): workshops and Lounge calls on video inside the page, on
-- Cloudflare's own video service instead of Zoom. Needs 20261117300000_service_modules.sql.
--
--   1. Admin, Live picks the Meetings provider: Zoom (as before, the default) or Cloudflare Realtime. Realtime is used
--      only while the realtime_video module is on with its keys saved; Meetings' own switch (meetingsOn), the
--      participant cap and who may join stay exactly as they are (public.meeting_join decides).
--   2. Realtime costs nothing for the first 1,000 GB of video sent out each month, then $0.05 per GB. The site keeps its
--      own estimate, counted on the server and never taken from browsers (code check M1): the realtime-room function
--      records each video feed it connects a member to and each one it closes, and the time between counts as
--      feed-minutes; a feed-hour counts as realtime_gb_per_stream_hour GB (0.6 by default, roughly 720p). A member
--      whose browser stops checking in for 45 seconds has their feeds closed at Cloudflare, counted up to that moment.
--      At realtime_warn_percent of the monthly cap (80% of 800 GB by default) the Super Admin gets a notice once that
--      month; at the cap, nobody can join a Realtime meeting until the month turns. The cap can't be set above the free
--      1,000 GB (code check M2: no paid service without Joey's yes). Cloudflare's own bill is the final word, so Joey also
--      sets a usage notification in Cloudflare as a backstop.
--   3. The realtime-room function (on the Cloudflare functions Worker) holds the Realtime app secret and is the only way in.
--      It keeps each member's Realtime sessions here (public.meeting_rtc, server only) so members only ever receive the
--      video of people in the same meeting.
-- Rollback: supabase/rollbacks/20261117320000_realtime_meetings.down.sql

-- 1. Settings -------------------------------------------------------------------------------------------------------------

alter table public.live_settings
  add column meeting_provider text not null default 'zoom' check (meeting_provider in ('zoom', 'cloudflare_realtime')),
  add column realtime_monthly_gb_cap numeric(10, 1) not null default 800 check (realtime_monthly_gb_cap between 0 and 1000),
  add column realtime_warn_percent int not null default 80 check (realtime_warn_percent between 1 and 100),
  add column realtime_gb_per_stream_hour numeric(6, 3) not null default 0.6 check (realtime_gb_per_stream_hour between 0.05 and 10);

-- 2. Usage, by month -------------------------------------------------------------------------------------------------------

create table public.realtime_usage (
  month date primary key,
  stream_minutes numeric(14, 2) not null default 0 check (stream_minutes >= 0),
  warned_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.realtime_usage enable row level security;
-- No reading rules: the Super Admin sees it through live_usage().

create function private.realtime_gb_this_month() returns numeric
language sql stable security definer set search_path = '' as $$
  select round(coalesce((select u.stream_minutes from public.realtime_usage u where u.month = date_trunc('month', now())::date), 0)
    * (select l.realtime_gb_per_stream_hour from public.live_settings l) / 60.0, 2)
$$;

-- Is Realtime the Meetings provider now, and is there allowance left this month?
create function private.realtime_meetings_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select l.meeting_provider = 'cloudflare_realtime' from public.live_settings l) and private.service_module_on('realtime_video')
$$;

-- 3. Each member's Realtime sessions in a meeting (server only) -----------------------------------------------------------

create table public.meeting_rtc (
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  publish_session text check (publish_session is null or publish_session ~ '^[A-Za-z0-9_-]{8,128}$'),
  receive_session text check (receive_session is null or receive_session ~ '^[A-Za-z0-9_-]{8,128}$'),
  -- The tracks this member publishes, by name (audio, video).
  tracks text[] not null default '{}' check (cardinality(tracks) <= 4),
  -- What the function has connected this member to receive: every transceiver (to close them), and the video ones (what
  -- counts). Kept by the server only.
  receiving_mids text[] not null default '{}' check (cardinality(receiving_mids) <= 100),
  receiving_video text[] not null default '{}' check (cardinality(receiving_video) <= 50),
  -- Counted up to here.
  last_usage_at timestamptz not null default now(),
  -- The browser's last check-in.
  last_beat_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (meeting_id, profile_id)
);
alter table public.meeting_rtc enable row level security;

-- Counts a meeting's video up to now: each member's connected video feeds times the minutes since last counted.
create function private.realtime_accrue(meeting uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare feed_minutes numeric;
begin
  perform 1 from public.meeting_rtc x where x.meeting_id = meeting for update;
  select coalesce(sum(cardinality(x.receiving_video) * greatest(extract(epoch from now() - x.last_usage_at) / 60.0, 0)), 0) into feed_minutes
    from public.meeting_rtc x where x.meeting_id = meeting;
  update public.meeting_rtc x set last_usage_at = now() where x.meeting_id = meeting;
  if feed_minutes > 0 then
    insert into public.realtime_usage (month, stream_minutes) values (date_trunc('month', now())::date, feed_minutes)
      on conflict (month) do update set stream_minutes = public.realtime_usage.stream_minutes + excluded.stream_minutes, updated_at = now();
  end if;
end $$;

-- Leaving or ending a meeting forgets the sessions, counted up to that moment.
create function private.forget_meeting_rtc() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'meeting_participants' then
    if new.left_at is not null then perform private.realtime_accrue(new.meeting_id); end if;
    if new.left_at is not null then delete from public.meeting_rtc r where r.meeting_id = new.meeting_id and r.profile_id = new.profile_id; end if;
  elsif new.status = 'ended' then
    perform private.realtime_accrue(new.id);
    delete from public.meeting_rtc r where r.meeting_id = new.id;
  end if;
  return new;
end $$;
create trigger forget_meeting_rtc after update of left_at on public.meeting_participants for each row execute function private.forget_meeting_rtc();
create trigger forget_meeting_rtc after update of status on public.meetings for each row execute function private.forget_meeting_rtc();

-- A member's check-in (and every join): counts the whole meeting's video up to now, warns the Super Admin once at the
-- warning point, and lists members whose browsers stopped checking in (45 seconds) and still have feeds connected, so the
-- function closes those at Cloudflare. Nothing here comes from the browser. Service role only (the realtime-room function).
create function public.realtime_settle(meeting uuid, who uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l public.live_settings;
  m date := date_trunc('month', now())::date;
  gb numeric;
  u public.realtime_usage;
  stale jsonb;
begin
  select * into l from public.live_settings;
  update public.meeting_rtc set last_beat_at = now() where meeting_id = meeting and profile_id = who;
  perform private.realtime_accrue(meeting);
  gb := private.realtime_gb_this_month();
  select * into u from public.realtime_usage x where x.month = m for update;
  if u.month is not null and u.warned_at is null and gb >= l.realtime_monthly_gb_cap * l.realtime_warn_percent / 100.0 then
    update public.realtime_usage set warned_at = now() where month = m;
    perform private.notify_link(p.id, 'usage_alert', null, '/admin', left('Video at ' || round(gb) || ' of ' || round(l.realtime_monthly_gb_cap) || ' GB this month', 40))
      from public.profiles p where p.platform_role = 'super_admin' and p.deleted_at is null;
    perform private.write_audit('live', 'Video calls reached ' || l.realtime_warn_percent || '% of this month''s cap',
      'About ' || round(gb) || ' GB of ' || round(l.realtime_monthly_gb_cap) || ' GB (an estimate; Cloudflare''s bill is the final word).');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('profileId', r.profile_id, 'session', r.receive_session, 'mids', to_jsonb(r.receiving_mids))), '[]'::jsonb) into stale
  from public.meeting_rtc r where r.meeting_id = meeting and r.profile_id <> who and r.last_beat_at < now() - interval '45 seconds'
    and r.receive_session is not null and cardinality(r.receiving_mids) > 0;
  return jsonb_build_object('gbUsed', gb, 'gbCap', l.realtime_monthly_gb_cap, 'atCap', gb >= l.realtime_monthly_gb_cap, 'stale', stale);
end $$;

-- What the function connected a member to receive, or closed: counted up to now first, so each feed counts from the
-- moment it was connected to the moment it was closed. Service role only.
create function public.realtime_receiving(meeting uuid, who uuid, added_mids text[], added_video text[], removed text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.realtime_accrue(meeting);
  update public.meeting_rtc r set
    receiving_mids = (select coalesce(array_agg(distinct x), '{}') from unnest(r.receiving_mids || coalesce(added_mids, '{}')) x where not x = any (coalesce(removed, '{}'))),
    receiving_video = (select coalesce(array_agg(distinct x), '{}') from unnest(r.receiving_video || coalesce(added_video, '{}')) x where not x = any (coalesce(removed, '{}'))),
    updated_at = now()
  where r.meeting_id = meeting and r.profile_id = who;
end $$;

-- What the realtime-room function needs before letting someone in: provider, module, allowance. Service role only.
create function public.realtime_allowance() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', private.realtime_meetings_on(), 'gbUsed', private.realtime_gb_this_month(),
    'gbCap', (select l.realtime_monthly_gb_cap from public.live_settings l),
    'atCap', private.realtime_gb_this_month() >= (select l.realtime_monthly_gb_cap from public.live_settings l))
$$;

-- The other people in the meeting who are publishing, with their session and track names. Service role only.
create function public.realtime_peers(meeting uuid, who uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('profileId', r.profile_id, 'name', coalesce(nullif(btrim(pr.display_name), ''), 'A member'), 'sessionId', r.publish_session, 'tracks', to_jsonb(r.tracks)) order by p.joined_at), '[]'::jsonb)
  from public.meeting_rtc r join public.meeting_participants p on p.meeting_id = r.meeting_id and p.profile_id = r.profile_id
  left join public.profiles pr on pr.id = r.profile_id
  where r.meeting_id = meeting and r.profile_id <> who and r.publish_session is not null and cardinality(r.tracks) > 0
    and p.left_at is null and p.last_seen_at > now() - interval '35 minutes'
$$;

-- 4. The screens ------------------------------------------------------------------------------------------------------------

-- As before, plus which provider meetings use.
create or replace function public.meeting_access(space uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'meetingsOn', (select l.meetings_on from public.live_settings l),
    'canHost', space is not null and private.can_host_meeting(space),
    'participantCap', (select l.meeting_participant_cap from public.live_settings l),
    'canJoinTier', auth.uid() is not null and private.module_access_for(auth.uid(), 'live') = 'full',
    'provider', case when private.realtime_meetings_on() then 'cloudflare_realtime' else 'zoom' end)
$$;

-- As before, plus Realtime's estimate this month.
create or replace function public.live_usage() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.live_settings; used int := private.camera_minutes_this_month(); gb numeric := private.realtime_gb_this_month();
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sees Live settings.'; end if;
  select * into l from public.live_settings;
  return jsonb_build_object('settings', to_jsonb(l) - 'id' - 'updated_by', 'minutesThisMonth', used,
    'nearLimit', used >= l.monthly_minute_ceiling * l.warn_at_percent / 100.0, 'atLimit', used >= l.monthly_minute_ceiling,
    'realtimeGbThisMonth', gb, 'realtimeOn', private.service_module_on('realtime_video'),
    'realtimeNearCap', gb >= l.realtime_monthly_gb_cap * l.realtime_warn_percent / 100.0, 'realtimeAtCap', gb >= l.realtime_monthly_gb_cap);
end $$;

-- As before, plus the Meetings provider and Realtime's cap.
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
    meeting_provider = coalesce(settings->>'meetingProvider', meeting_provider),
    -- Never past the free 1,000 GB (code check M2): spending money on video needs Joey's yes first.
    realtime_monthly_gb_cap = least(greatest(coalesce((settings->>'realtimeMonthlyGbCap')::numeric, realtime_monthly_gb_cap), 0), 1000),
    realtime_warn_percent = coalesce((settings->>'realtimeWarnPercent')::int, realtime_warn_percent),
    updated_at = now(), updated_by = auth.uid();
  perform private.write_audit_about('live', 'Changed Live settings', null, null, before_row,
    (select to_jsonb(l) - 'updated_at' - 'updated_by' - 'id' from public.live_settings l));
end $$;

-- 5. The Super Admin's notice ----------------------------------------------------------------------------------------------

-- Rebuilt from the kinds already allowed, so it keeps whatever other modules have added (same parser as Connections).
do $$
declare kinds text[]; def text;
begin
  select pg_get_constraintdef(c.oid) into def from pg_constraint c where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass;
  -- The check reads either IN ('a', 'b') or = ANY ('{a,b}'::text[]), depending on who last wrote it.
  select array_agg(distinct k order by k) into kinds from (
    select (regexp_matches(coalesce(def, ''), '''([a-z_]+)''::text', 'g'))[1] k
    union select btrim(unnest(string_to_array((regexp_match(coalesce(def, ''), '''\{([^}]*)\}'''))[1], ',')))
    union select 'usage_alert'
  ) x where k ~ '^[a-z_]+$';
  alter table public.notifications drop constraint if exists notifications_kind_check;
  execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', kinds);
end $$;

-- 6. Grants ----------------------------------------------------------------------------------------------------------------

revoke all on public.realtime_usage, public.meeting_rtc from anon, authenticated, service_role;
grant all on public.realtime_usage, public.meeting_rtc to service_role;
revoke execute on function private.realtime_gb_this_month(), private.realtime_meetings_on(), private.realtime_accrue(uuid), private.forget_meeting_rtc() from public, anon, authenticated;
revoke execute on function public.realtime_settle(uuid, uuid), public.realtime_receiving(uuid, uuid, text[], text[], text[]), public.realtime_allowance(), public.realtime_peers(uuid, uuid) from public, anon, authenticated;
grant execute on function public.realtime_settle(uuid, uuid), public.realtime_receiving(uuid, uuid, text[], text[], text[]), public.realtime_allowance(), public.realtime_peers(uuid, uuid) to service_role;
