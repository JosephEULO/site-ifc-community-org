-- Undo 20261117150000_location_and_hero_privacy: the location checks come out of the four functions, and profile
-- heroes are readable as before.
do $$
declare f record; def text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (('public', 'profile_page'), ('private', 'member_card'), ('public', 'my_connections'), ('public', 'find_members'))
  loop
    def := pg_get_functiondef(f.oid);
    if position('shows_location' in def) = 0 then continue; end if;
    def := replace(def, '''location'', case when private.shows_location(p.id) then p.location else '''' end', '''location'', p.location');
    def := replace(def, 'private.shows_location(p.id) and lower(p.location) like', 'lower(p.location) like');
    execute def;
  end loop;
end $$;
create or replace function private.can_see_hero(slider uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_hero_owner(h.space_id, h.event_id, h.project_id) from public.hero_sliders h where h.id = slider), false)
$$;
drop policy if exists "heroes are public where their owner is" on public.hero_sliders;
create policy "heroes are public where their owner is" on public.hero_sliders for select
  using (private.can_see_hero_owner(space_id, event_id, project_id));
drop function if exists private.shows_location(uuid);
