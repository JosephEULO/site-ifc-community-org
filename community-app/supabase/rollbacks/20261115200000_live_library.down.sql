-- Undo 20261115200000_live_library.sql: ending a Live saves to the library only when there's a replay again, and the
-- stale-session sweep goes back to ending sessions without saving. Library entries already saved stay.
create or replace function private.end_stale_live_sessions() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.live_sessions s
     set status = 'ended', ended_at = least(now(), s.last_seen_at + case when s.kind = 'camera' then interval '90 seconds' else interval '4 hours' end)
   where s.status = 'live'
     and s.last_seen_at < now() - case when s.kind = 'camera' then interval '90 seconds' else interval '4 hours' end;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.end_live_session(session uuid, replay_link text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.live_sessions;
  replay text;
  parsed text[];
  res uuid;
  mins int;
begin
  select * into s from public.live_sessions x where x.id = session for update;
  if s.id is null then raise exception 'That session isn''t here.'; end if;
  if s.host_id is distinct from auth.uid() and not private.can_moderate_space(s.space_id) then
    raise exception 'Only the host or a moderator can end this session.';
  end if;
  if s.status = 'ended' then return s.resource_id; end if;
  if nullif(btrim(coalesce(replay_link, '')), '') is not null then
    parsed := private.live_link(replay_link);
    if parsed is null or parsed[1] <> 'embed' then raise exception 'A replay link must be a YouTube, Facebook, Twitch, Vimeo or StreamYard link.'; end if;
    replay := parsed[3];
  elsif s.kind = 'embed' and s.provider in ('youtube', 'vimeo', 'facebook', 'twitch') then
    replay := (select l.url from public.live_session_links l where l.session_id = s.id);
  elsif s.kind = 'camera' and exists (select 1 from public.live_camera c where c.session_id = s.id and c.replay_uid is not null) then
    replay := (select g.site_url from public.guide_settings g) || '/live/' || s.id::text;
  end if;
  mins := greatest(1, ceil(extract(epoch from now() - s.started_at) / 60.0)::int);
  update public.live_sessions set status = 'ended', ended_at = now(), minutes = mins where id = s.id;
  if s.kind = 'camera' then
    insert into public.camera_minutes (month, minutes) values (date_trunc('month', current_date)::date, mins)
      on conflict (month) do update set minutes = public.camera_minutes.minutes + excluded.minutes;
  end if;
  if replay is not null then
    update public.live_session_links set replay_url = replay where session_id = s.id;
    insert into public.resources (title, description, category_id, created_by, space_id)
      values (left('Replay: ' || s.title, 120), left(s.description, 1000), 'live-replays', coalesce(s.host_id, auth.uid()), s.space_id) returning id into res;
    insert into public.resource_versions (resource_id, version, link_url, note, created_by) values (res, 1, replay, 'Live replay', coalesce(s.host_id, auth.uid()));
    update public.live_sessions set resource_id = res where id = s.id;
  end if;
  perform private.write_audit_about('live', 'Ended a Live session: ' || s.title, 'space', s.space_id::text, null, jsonb_build_object('session', s.id, 'replay', replay is not null));
  return res;
end $$;

drop function if exists private.save_live_to_library(uuid);
