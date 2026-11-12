-- Undo 20261112100000_core_schema.sql. Destroys every core table and its data.
drop table if exists public.audit_log, public.module_access, public.space_modules, public.community_modules,
  public.lab_application_events, public.lab_applications, public.reactions, public.comments, public.posts,
  public.space_moderators, public.space_members, public.spaces, public.profile_roles, public.roles,
  public.departments, public.role_categories, public.profiles cascade;
drop type if exists public.tier_id, public.audit_area, public.application_action, public.application_status,
  public.reaction_kind, public.post_visibility, public.space_kind, public.space_visibility, public.platform_role;
drop schema if exists private cascade;
-- The citext extension and the extensions schema are left in place: other projects may use them.
