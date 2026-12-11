-- LIVE avatars (Joey, 2026-11-15: "One entity. One avatar. One synchronized LIVE status. Everywhere.").
-- live_sessions stays the one authoritative source. This adds:
--   1. A heartbeat: the host's open Live page touches last_seen_at every 30 seconds while the session is live.
--   2. Expiry, so a broadcast that stops without "End" never stays LIVE: a camera session with no heartbeat for
--      90 seconds ends; a link session (YouTube, Zoom and the like, which stream elsewhere) ends after 4 hours with no
--      heartbeat. Swept every minute by pg_cron where it's installed, and on every live_status() call either way.
--   3. live_status(): what's live now, for everyone's first load and for reconnecting clients. Row security applies,
--      so a session in a Space you can't see never shows (and neither does its host's LIVE badge).
--   4. live_sessions in the supabase_realtime publication, so starts and ends reach every open page at once
--      (a status change to 'ended' is the app's live_session_ended event).
-- Rollback: supabase/rollbacks/20261115180000_live_status.down.sql

alter table public.live_sessions add column last_seen_at timestamptz not null default now();

create function private.end_stale_live_sessions() returns int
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
revoke execute on function private.end_stale_live_sessions() from public;

-- The host (or whoever may run the Space's Live) keeps their session alive while its page is open.
create function public.live_heartbeat(session uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare sp uuid; host uuid;
begin
  select s.space_id, s.host_id into sp, host from public.live_sessions s where s.id = session and s.status = 'live';
  if sp is null then return false; end if;
  if auth.uid() is null or (auth.uid() is distinct from host and not private.can_go_live(sp, 'embed')) then return false; end if;
  update public.live_sessions set last_seen_at = now() where id = session and status = 'live';
  return true;
end $$;
revoke execute on function public.live_heartbeat(uuid) from public, anon;
grant execute on function public.live_heartbeat(uuid) to authenticated;

-- Live now, as the caller may see it. Ends anything stale first, so no one is shown LIVE after their broadcast stopped.
create function public.live_status() returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform private.end_stale_live_sessions();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'spaceId', s.space_id, 'hostId', s.host_id, 'eventId', s.event_id, 'title', s.title, 'startedAt', s.started_at) order by s.started_at)
      from public.live_sessions s where s.status = 'live'
  ), '[]'::jsonb);
end $$;
revoke execute on function public.live_status() from public;
grant execute on function public.live_status() to anon, authenticated;
grant execute on function private.end_stale_live_sessions() to anon, authenticated;

-- Realtime and the minute sweep, on Supabase (the local test database has neither, so each is skipped there).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_sessions') then
    execute 'alter publication supabase_realtime add table public.live_sessions';
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.schedule('ifc-end-stale-live', '* * * * *', 'select private.end_stale_live_sessions()')$q$;
  end if;
end $$;
