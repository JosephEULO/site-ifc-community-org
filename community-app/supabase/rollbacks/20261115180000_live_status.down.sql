-- Undoes 20261115180000_live_status.sql. LIVE badges then rely on hosts pressing End.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = ''ifc-end-stale-live''';
  end if;
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_sessions') then
    execute 'alter publication supabase_realtime drop table public.live_sessions';
  end if;
end $$;
drop function if exists public.live_status();
drop function if exists public.live_heartbeat(uuid);
drop function if exists private.end_stale_live_sessions();
alter table public.live_sessions drop column if exists last_seen_at;
