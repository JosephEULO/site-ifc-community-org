-- "N members" on Space cards and pages counts only people who count (code check H4, Nov 16): demo people only when
-- demo counts are on (private.demo_counts(), the same rule as community_stats()), and never deleted or trashed
-- accounts. The embedded space_members(count) counted demo people whenever demo content was on.
create or replace function public.space_member_counts() returns table (space_id uuid, members bigint)
language sql stable security definer set search_path = '' as $$
  select sm.space_id, count(*)
  from public.space_members sm
  join public.profiles p on p.id = sm.profile_id
  where p.deleted_at is null and p.trashed_at is null and (not p.is_demo or private.demo_counts())
    -- Only Spaces whose member list this viewer may see, the same rule as the space_members policy.
    and private.can_see_space_members(sm.space_id)
  group by sm.space_id
$$;
revoke execute on function public.space_member_counts() from public;
grant execute on function public.space_member_counts() to anon, authenticated;
