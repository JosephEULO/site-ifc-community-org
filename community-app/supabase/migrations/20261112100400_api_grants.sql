-- Phase 2, milestone 1: which tables the app's API roles can reach at all. Nothing is reachable
-- until it is granted here. Row-level
-- security (20261112100100_access_rules.sql) then decides row by row; a grant alone opens nothing.
-- Undo: supabase/rollbacks/20261112100400_api_grants.down.sql

-- Start from nothing, so every project ends up the same whatever its "auto-expose" setting
-- (ifc-dev has it off; ifc-staging was made through the API and may differ).
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon;
grant execute on function public.submit_lab_application(jsonb), public.review_lab_application(uuid, text, text),
  public.set_moderator(uuid, boolean) to authenticated;

-- Signed-out visitors can only read, and only what the read rules allow.
grant select on public.profiles, public.role_categories, public.departments, public.roles, public.profile_roles,
  public.spaces, public.space_members, public.space_moderators, public.posts, public.comments, public.reactions,
  public.community_modules, public.space_modules, public.module_access
  to anon;

-- Signed-in members: reads, plus the writes their rules allow. No delete on posts or comments
-- (moderators hide instead), and the audit log and Lab tables are read-only here: they're
-- written only by database functions.
grant select on all tables in schema public to authenticated;
grant insert, update, delete on public.profile_roles, public.space_members, public.space_moderators, public.reactions,
  public.role_categories, public.departments, public.space_modules
  to authenticated;
grant insert, update on public.posts, public.comments, public.roles, public.spaces to authenticated;
grant update on public.profiles, public.community_modules, public.module_access to authenticated;

-- Server jobs (never the browser) use the service role, which bypasses row-level security.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
