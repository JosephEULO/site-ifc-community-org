-- Every ended Live goes into the library (Joey, 2026-11-15: "When a live ends that live with the replay and all the
-- comments and all the questions should be saved in the library").
--   - One "Live replays" resource per ended session, in the session's Space, so it follows that Space's visibility
--     (a private Space's replay stays private). It opens the session's own page, which plays the replay when there is
--     one and keeps the whole chat and every question, read-only, with their times.
--   - Saved however the session ends: the host or a moderator pressing End, or the stale-session sweep
--     (20261115180000_live_status.sql), which now also counts camera minutes for what it ends.
--   - Replays: YouTube, Vimeo, Facebook and Twitch keep the recording at the stream's own address; a camera session
--     has one only when its recording reached Cloudflare Stream. Nothing new is recorded or stored here, and nothing
--     paid is switched on. Without a recording the page says so and still keeps the chat and questions.
-- Staff edit or hide these entries like any other resource. Rollback: supabase/rollbacks/20261115200000_live_library.down.sql

create function private.save_live_to_library(sid uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.live_sessions;
  site text;
  link text;
  res uuid;
  n_chat int;
  n_questions int;
begin
  select * into s from public.live_sessions x where x.id = sid;
  if s.id is null or s.status <> 'ended' then return null; end if;
  if s.resource_id is not null and exists (select 1 from public.resources r where r.id = s.resource_id) then return s.resource_id; end if;
  -- These platforms keep the recording at the stream's own address.
  update public.live_session_links l set replay_url = l.url
   where l.session_id = s.id and l.replay_url is null and l.url is not null
     and s.kind = 'embed' and s.provider in ('youtube', 'vimeo', 'facebook', 'twitch');
  select g.site_url into site from public.guide_settings g limit 1;
  link := case when site ~ '^https://' then site || '/live/' || s.id::text
               else (select l.replay_url from public.live_session_links l where l.session_id = s.id) end;
  if link is null then return null; end if;
  select count(*) filter (where m.kind = 'chat' and m.hidden_at is null), count(*) filter (where m.kind = 'question' and m.hidden_at is null)
    into n_chat, n_questions from public.live_messages m where m.session_id = s.id;
  insert into public.resources (title, description, category_id, created_by, space_id)
    values (
      left('Replay: ' || s.title, 120),
      left(concat_ws(E'\n\n', nullif(btrim(s.description), ''),
        format('Live on %s, %s min. %s chat %s and %s %s, kept with the replay.',
          to_char(s.started_at at time zone 'America/New_York', 'Mon FMDD, YYYY'), coalesce(s.minutes, 1),
          n_chat, case when n_chat = 1 then 'message' else 'messages' end, n_questions, case when n_questions = 1 then 'question' else 'questions' end)), 1000),
      'live-replays', s.host_id, s.space_id)
    returning id into res;
  insert into public.resource_versions (resource_id, version, link_url, note, created_by)
    values (res, 1, link, 'Live replay with its chat and questions', s.host_id);
  update public.live_sessions set resource_id = res where id = s.id;
  return res;
end $$;
revoke execute on function private.save_live_to_library(uuid) from public, anon, authenticated;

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
  if s.status = 'ended' then return coalesce(s.resource_id, private.save_live_to_library(s.id)); end if;
  if nullif(btrim(coalesce(replay_link, '')), '') is not null then
    parsed := private.live_link(replay_link);
    if parsed is null or parsed[1] <> 'embed' then raise exception 'A replay link must be a YouTube, Facebook, Twitch, Vimeo or StreamYard link.'; end if;
    replay := parsed[3];
  elsif s.kind = 'camera' and exists (select 1 from public.live_camera c where c.session_id = s.id and c.replay_uid is not null) then
    -- The host's recording went to Cloudflare Stream; it plays on the session's own page, for people who can watch it.
    replay := (select g.site_url from public.guide_settings g) || '/live/' || s.id::text;
  end if;
  mins := greatest(1, ceil(extract(epoch from now() - s.started_at) / 60.0)::int);
  update public.live_sessions set status = 'ended', ended_at = now(), minutes = mins where id = s.id;
  if s.kind = 'camera' then
    insert into public.camera_minutes (month, minutes) values (date_trunc('month', current_date)::date, mins)
      on conflict (month) do update set minutes = public.camera_minutes.minutes + excluded.minutes;
  end if;
  if replay is not null then update public.live_session_links set replay_url = replay where session_id = s.id; end if;
  res := private.save_live_to_library(s.id);
  perform private.write_audit_about('live', 'Ended a Live session: ' || s.title, 'space', s.space_id::text, null,
    jsonb_build_object('session', s.id, 'replay', exists (select 1 from public.live_session_links l where l.session_id = s.id and l.replay_url is not null), 'library', res));
  return res;
end $$;

create or replace function private.end_stale_live_sessions() returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0; r record;
begin
  for r in
    with stale as (
      update public.live_sessions s
         set status = 'ended',
             ended_at = least(now(), s.last_seen_at + case when s.kind = 'camera' then interval '90 seconds' else interval '4 hours' end),
             minutes = greatest(1, ceil(extract(epoch from least(now(), s.last_seen_at + case when s.kind = 'camera' then interval '90 seconds' else interval '4 hours' end) - s.started_at) / 60.0)::int)
       where s.status = 'live'
         and s.last_seen_at < now() - case when s.kind = 'camera' then interval '90 seconds' else interval '4 hours' end
      returning s.id, s.kind, s.minutes
    )
    select * from stale
  loop
    n := n + 1;
    if r.kind = 'camera' then
      insert into public.camera_minutes (month, minutes) values (date_trunc('month', current_date)::date, r.minutes)
        on conflict (month) do update set minutes = public.camera_minutes.minutes + excluded.minutes;
    end if;
    perform private.save_live_to_library(r.id);
  end loop;
  return n;
end $$;
