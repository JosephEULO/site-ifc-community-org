-- Batch 5 review L3 (Nov 16): Admin's "N members hold this role" counts people only. AI guides and demo AI accounts
-- that carry a role are left out, as they are from the site's other member counts. Replaces file 47's function.
create or replace function public.role_holder_counts() returns table (role_id text, holders bigint)
language sql stable security definer set search_path = '' as $$
  select pr.role_id, count(*)
    from public.profile_roles pr
    join public.profiles p on p.id = pr.profile_id
   where auth.uid() is not null and p.deleted_at is null and p.trashed_at is null and not p.is_ai
     and (not p.is_demo or private.demo_counts())
   group by pr.role_id
$$;
revoke execute on function public.role_holder_counts() from public, anon;
grant execute on function public.role_holder_counts() to authenticated;
