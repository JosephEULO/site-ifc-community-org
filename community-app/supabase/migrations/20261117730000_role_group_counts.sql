-- How many people are in each part of a people group on Discover's category panels (Joey, Nov 16: the redesigned
-- panels show "42 members" under Camera, Voice, Directors and so on). Each part is a set of roles, so one person who
-- holds two Camera roles counts once. People only: no AI accounts, nobody deleted or in the trash; demo people count
-- only where Admin lets demo content count in stats (as the community stats do). Signed-in members only.
create or replace function public.role_group_counts(groups jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := '{}'::jsonb;
  k text;
  ids text[];
begin
  if auth.uid() is null then raise exception 'permission denied for function role_group_counts'; end if;
  if groups is null or jsonb_typeof(groups) <> 'object' then raise exception 'Send the groups as an object of role lists.'; end if;
  if (select count(*) from jsonb_object_keys(groups)) > 40 then raise exception 'Ask for 40 groups at most.'; end if;
  for k in select jsonb_object_keys(groups) loop
    if jsonb_typeof(groups -> k) <> 'array' or jsonb_array_length(groups -> k) > 80 then
      raise exception 'Each group is a list of at most 80 roles.';
    end if;
    select coalesce(array_agg(x), '{}') into ids from jsonb_array_elements_text(groups -> k) x;
    result := result || jsonb_build_object(k, (
      select count(distinct pr.profile_id)
        from public.profile_roles pr
        join public.profiles p on p.id = pr.profile_id
       where pr.role_id = any(ids)
         and p.deleted_at is null and p.trashed_at is null
         and (not coalesce(p.is_ai, false) or p.is_demo)
         and (not p.is_demo or private.demo_counts())
    ));
  end loop;
  return result;
end $$;
revoke execute on function public.role_group_counts(jsonb) from public, anon;
grant execute on function public.role_group_counts(jsonb) to authenticated;
