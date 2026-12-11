-- Community at a Glance (Joey, 2026-11-15): the live counts on the Home card. Members (accounts that aren't deleted,
-- in the trash or an AI guide), projects (not in the trash) and upcoming events (scheduled, not yet started, not in the
-- trash). Counts only, no names, so anyone may read them.
-- Rollback: supabase/rollbacks/20261115170000_community_stats.down.sql
create function public.community_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'members', (select count(*) from public.profiles p where p.deleted_at is null and p.trashed_at is null and not coalesce(p.is_ai, false)),
    'projects', (select count(*) from public.projects x where x.trashed_at is null),
    'upcomingEvents', (select count(*) from public.events e where e.trashed_at is null and e.status = 'scheduled' and e.starts_at >= now())
  )
$$;
revoke execute on function public.community_stats() from public;
grant execute on function public.community_stats() to anon, authenticated;
