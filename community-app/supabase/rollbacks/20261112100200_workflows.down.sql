-- Undo 20261112100200_workflows.sql: removes the workflow functions and triggers. Tables, data and
-- access rules stay.
drop function if exists public.review_lab_application(uuid, text, text), public.submit_lab_application(jsonb),
  public.set_moderator(uuid, boolean);
drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists audit_roles on public.roles;
drop trigger if exists audit_module_access on public.module_access;
drop trigger if exists audit_community_modules on public.community_modules;
drop trigger if exists audit_comment on public.comments;
drop trigger if exists guard_comment on public.comments;
drop trigger if exists audit_post on public.posts;
drop trigger if exists guard_post on public.posts;
drop trigger if exists audit_space on public.spaces;
drop trigger if exists guard_space on public.spaces;
drop trigger if exists audit_profile on public.profiles;
drop trigger if exists guard_profile on public.profiles;
drop function if exists private.lab_answer_problems(jsonb), private.audit_settings(), private.audit_comment(),
  private.guard_comment(), private.audit_post(), private.guard_post(), private.audit_space(), private.guard_space(),
  private.audit_profile(), private.guard_profile(), private.handle_new_user(), private.from_app_user(),
  private.clip(text), private.display_name_of(uuid), private.write_audit(public.audit_area, text, text);
