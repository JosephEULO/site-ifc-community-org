-- Undo 20261117710000_member_places: members' structured places are removed (their display location on the profile stays).
do $$
declare body text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  added text := chr(10) || '    ''place'', (select to_jsonb(x) - ''profile_id'' - ''updated_by'' from public.member_places x where x.profile_id = me),';
begin
  if position(added in body) > 0 then execute replace(body, added, ''); end if;
end $$;
drop trigger if exists forget_member_place on public.profiles;
drop function if exists private.forget_member_place();
drop function if exists public.location_stats();
drop function if exists public.my_place_needed();
drop function if exists public.member_place(uuid);
drop function if exists public.save_member_place(uuid, text, text, text, boolean);
drop function if exists private.place_display(text, text, text);
drop function if exists private.country_name(text);
drop table if exists public.member_places;
delete from public.community_modules where id = 'member_location';
