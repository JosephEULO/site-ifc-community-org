-- Code check follow-up (Nov 16): a member's location can no longer be read straight off the profiles table, and
-- profile hero slides follow trash and the demo switch in the access rule itself.
--
-- 1. Signed-in members may read every profiles column except location. Each person's location comes from
--    profile_locations(), which shows it only where they allow it (Show my location), to themselves and to moderators.
--    Profile pages, cards, the directory and Connections already hide it (file 44).
--    A column added to profiles later needs `select private.grant_profile_columns();` in its migration; the
--    database tests fail until it is there.
-- 2. set_moderator() no longer reads the whole row back with `returning *` (which needs every column).
-- 3. The hero slides read rule also checks trash and the demo switch, as can_see_hero() does.

create or replace function private.grant_profile_columns() returns void
language plpgsql security definer set search_path = '' as $$
declare cols text;
begin
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into cols
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name <> 'location';
  -- Revoking the table privilege also revokes earlier column grants, so this is safe to run again. Visitors (anon)
  -- keep their own card-column grants; they never had location.
  revoke select on public.profiles from authenticated;
  execute format('grant select (%s) on public.profiles to authenticated', cols);
end $$;
revoke execute on function private.grant_profile_columns() from public, anon, authenticated;
select private.grant_profile_columns();

create or replace function public.profile_locations(ids uuid[]) returns table (id uuid, location text)
language sql stable security definer set search_path = '' as $$
  select p.id, case when private.shows_location(p.id) then coalesce(p.location, '') else '' end
    from public.profiles p
   where auth.uid() is not null and p.id = any (ids)
     and (p.id = auth.uid() or private.can_moderate()
          or (p.deleted_at is null and p.trashed_at is null and (not p.is_demo or private.demo_on())))
$$;
revoke execute on function public.profile_locations(uuid[]) from public, anon;
grant execute on function public.profile_locations(uuid[]) to authenticated;

-- The whole row, for functions that hand one back; location only where it may be shown.
create or replace function private.profile_row(target uuid) returns public.profiles
language plpgsql stable security definer set search_path = '' as $$
declare r public.profiles;
begin
  select * into r from public.profiles p where p.id = target;
  if r.id is not null and not private.shows_location(target) then r.location := ''; end if;
  return r;
end $$;
revoke execute on function private.profile_row(uuid) from public, anon;
grant execute on function private.profile_row(uuid) to authenticated;

do $$
declare def text;
begin
  def := pg_get_functiondef('public.set_moderator(uuid, boolean)'::regprocedure);
  if position('returning * into result;' in def) > 0 then
    def := replace(def, 'returning * into result;', 'returning id into result.id;
  if result.id is not null then result := private.profile_row(result.id); end if;');
    execute def;
  end if;
end $$;

-- Read from the row's own columns, so a new slide can still be read back as it is inserted.
create or replace function private.profile_shown(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = target and p.deleted_at is null and p.trashed_at is null
                 and (not p.is_demo or private.demo_on()))
$$;
revoke execute on function private.profile_shown(uuid) from public;
grant execute on function private.profile_shown(uuid) to authenticated, anon;
drop policy if exists "heroes are public where their owner is" on public.hero_sliders;
create policy "heroes are public where their owner is" on public.hero_sliders for select
  using (case when profile_id is not null then private.sees_full_profile(profile_id) and private.profile_shown(profile_id)
              else private.can_see_hero_owner(space_id, event_id, project_id) end);
