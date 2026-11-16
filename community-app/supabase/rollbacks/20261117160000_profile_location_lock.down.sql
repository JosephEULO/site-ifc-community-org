-- Undo 20261117160000_profile_location_lock: profiles is readable whole again, set_moderator reads its row back as
-- before, and the hero slides rule goes back to file 44's.
grant select on public.profiles to authenticated;
do $$
declare def text;
begin
  def := pg_get_functiondef('public.set_moderator(uuid, boolean)'::regprocedure);
  if position('private.profile_row' in def) > 0 then
    def := replace(def, 'returning id into result.id;
  if result.id is not null then result := private.profile_row(result.id); end if;', 'returning * into result;');
    execute def;
  end if;
end $$;
drop policy if exists "heroes are public where their owner is" on public.hero_sliders;
create policy "heroes are public where their owner is" on public.hero_sliders for select
  using (case when profile_id is not null then private.sees_full_profile(profile_id)
              else private.can_see_hero_owner(space_id, event_id, project_id) end);
drop function if exists public.profile_locations(uuid[]);
drop function if exists private.profile_row(uuid);
drop function if exists private.profile_shown(uuid);
drop function if exists private.grant_profile_columns();
