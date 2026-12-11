-- Rough Cuts Insight, part 2 (Joey, 2026-11-14): the filmmaker's grid, consensus counts and heatmap.
--
-- Those are worked out from the notes the filmmaker can already read (part 1's rules decide that; nothing here widens
-- them). The one new fact is the honest denominator: how many people opened each version. A viewer's first visit
-- to a version is recorded once; the viewer can read their own record and nobody else's, and the film's owner gets
-- only the count per version, never who. Moderators get nothing here. A deleted account's visits go with its notes.

create table public.insight_views (
  version_id uuid not null references public.film_versions (id) on delete cascade,
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  film_id uuid not null references public.films (id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  primary key (version_id, viewer_id)
);
create index insight_views_film on public.insight_views (film_id);
alter table public.insight_views enable row level security;
create policy "your own visits" on public.insight_views for select using (viewer_id = auth.uid());
revoke all on public.insight_views from public, anon, authenticated;
grant select on public.insight_views to authenticated;
grant all on public.insight_views to service_role;

-- A member opening an Insight film's version they can watch. The owner's own visits don't count.
create function public.mark_insight_viewed(film uuid, version uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not private.is_active_member(me) then return; end if;
  if not exists (select 1 from public.films f where f.id = film and f.insight) or not private.can_watch_film(film) or private.owns_film(film) then return; end if;
  if not exists (select 1 from public.film_versions v where v.id = version and v.film_id = film) then raise exception 'That version isn''t part of this film.'; end if;
  insert into public.insight_views (version_id, viewer_id, film_id) values (version, me, film) on conflict do nothing;
end $$;

-- For the film's owner: how many people opened each version. Counts only.
create function public.insight_view_counts(film uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.owns_film(film) then raise exception 'Only the filmmaker sees who opened their film.'; end if;
  return coalesce((select jsonb_object_agg(v.id, (select count(*) from public.insight_views x where x.version_id = v.id))
    from public.film_versions v where v.film_id = film), '{}'::jsonb);
end $$;

create function private.forget_insight_views() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then delete from public.insight_views where viewer_id = new.id; end if;
  return new;
end $$;
create trigger forget_insight_views after update of deleted_at on public.profiles for each row execute function private.forget_insight_views();

revoke execute on function private.forget_insight_views() from public, anon, authenticated;
revoke execute on function public.mark_insight_viewed(uuid, uuid), public.insight_view_counts(uuid) from public, anon;
grant execute on function public.mark_insight_viewed(uuid, uuid), public.insight_view_counts(uuid) to authenticated;
