-- Undo 20261112100100_access_rules.sql: drops every policy, turns row-level security off and
-- removes the helper functions. The tables and data stay.
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('profiles', 'role_categories', 'departments', 'roles', 'profile_roles', 'spaces', 'space_members',
      'space_moderators', 'posts', 'comments', 'reactions', 'lab_applications', 'lab_application_events',
      'community_modules', 'space_modules', 'module_access', 'audit_log')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    execute format('alter table public.%I disable row level security', r.tablename);
  end loop;
end $$;
drop function if exists private.post_visibility_for_space(uuid), private.can_see_post(uuid),
  private.can_read_post(public.post_visibility, uuid), private.can_participate_in_space(uuid), private.can_see_space(uuid),
  private.space_kind_of(uuid), private.space_visibility_of(uuid), private.is_space_moderator(uuid),
  private.is_space_member(uuid), private.can_moderate(), private.is_super_admin(), private.my_role();
