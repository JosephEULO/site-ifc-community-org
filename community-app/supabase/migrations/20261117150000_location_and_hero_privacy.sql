-- Two privacy gaps from the security check (M1, M2; Nov 16).
--
-- M1. "Show my location on my profile" is now kept by the database everywhere a profile's city is handed out: the
-- profile page, member cards (directory, mentions, Discover), the member directory's location search, and the
-- Connections list. The member themselves and moderators still see it. Each function gets the check added in place,
-- so other changes to it are kept. (Direct reads of profiles.location are a separate, bigger change: see the notes.)
create or replace function private.shows_location(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select target = auth.uid() or private.can_moderate()
    or coalesce((select s.show_location from public.account_settings s where s.profile_id = target), true)
$$;
revoke execute on function private.shows_location(uuid) from public;
grant execute on function private.shows_location(uuid) to anon, authenticated, service_role;

do $$
declare f record; def text; changed text;
begin
  for f in
    select p.oid, n.nspname || '.' || p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (('public', 'profile_page'), ('private', 'member_card'), ('public', 'my_connections'), ('public', 'find_members'))
  loop
    def := pg_get_functiondef(f.oid);
    if position('shows_location' in def) > 0 then continue; end if;
    changed := replace(def, '''location'', p.location', '''location'', case when private.shows_location(p.id) then p.location else '''' end');
    changed := replace(changed, 'lower(p.location) like', 'private.shows_location(p.id) and lower(p.location) like');
    if changed <> def then execute changed; end if;
  end loop;
end $$;

-- M2. A member's profile hero slides follow the profile's own visibility (members only, or everyone), and never show
-- for a trashed account or a demo person while demo content is off. They used to be readable by anyone.
create or replace function private.can_see_hero(slider uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select case
      when h.profile_id is not null then private.sees_full_profile(h.profile_id)
        and exists (select 1 from public.profiles p where p.id = h.profile_id and p.deleted_at is null
                    and p.trashed_at is null and (not p.is_demo or private.demo_on()))
      else private.can_see_hero_owner(h.space_id, h.event_id, h.project_id) end
    from public.hero_sliders h where h.id = slider), false)
$$;
drop policy if exists "heroes are public where their owner is" on public.hero_sliders;
create policy "heroes are public where their owner is" on public.hero_sliders for select
  using (case when profile_id is not null then private.sees_full_profile(profile_id)
              else private.can_see_hero_owner(space_id, event_id, project_id) end);
