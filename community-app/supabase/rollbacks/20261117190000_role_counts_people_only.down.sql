-- Undo 20261117190000_role_counts_people_only: role counts include AI accounts again (file 47's version).
create or replace function public.role_holder_counts() returns table (role_id text, holders bigint)
language sql stable security definer set search_path = '' as $$
  select pr.role_id, count(*)
    from public.profile_roles pr
    join public.profiles p on p.id = pr.profile_id
   where auth.uid() is not null and p.deleted_at is null and p.trashed_at is null
     and (not p.is_demo or private.demo_counts())
   group by pr.role_id
$$;
