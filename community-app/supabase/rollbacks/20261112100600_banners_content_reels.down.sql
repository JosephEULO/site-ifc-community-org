-- Undo 20261112100600_banners_content_reels.sql. The audit areas 'site' and 'project' stay (Postgres
-- can't drop an enum value); audit rows that use them are kept.
drop table if exists public.profile_reels;
drop function if exists private.guard_reel();
drop function if exists private.is_reel_link(text);
drop table if exists public.projects;
drop table if exists public.events;
drop function if exists private.audit_content();
drop function if exists private.guard_content();
drop type if exists public.project_status;
drop type if exists public.project_kind;
drop type if exists public.event_status;
drop type if exists public.event_kind;
drop table if exists public.site_images;
drop function if exists private.audit_site_image();
drop function if exists private.touch_site_image();

create or replace function private.guard_space() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.id <> old.id or new.kind <> old.kind or new.created_at <> old.created_at then raise exception 'That can''t be changed.'; end if;
  if not private.is_super_admin() and (to_jsonb(new) - 'cover' - 'icon') <> (to_jsonb(old) - 'cover' - 'icon') then
    raise exception 'Only the super-admin can change a Space''s details.';
  end if;
  return new;
end $$;
create or replace function private.audit_space() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return null; end if;
  if tg_op = 'INSERT' then
    perform private.write_audit('space', 'Created the Space ' || new.name);
    return null;
  end if;
  if new.cover is distinct from old.cover then perform private.write_audit('space', 'Changed the banner of ' || new.name); end if;
  if new.icon is distinct from old.icon then perform private.write_audit('space', 'Changed the picture of ' || new.name); end if;
  if (to_jsonb(new) - 'cover' - 'icon') <> (to_jsonb(old) - 'cover' - 'icon') then
    perform private.write_audit('space', 'Edited the Space ' || new.name,
      case when new.visibility <> old.visibility then 'Who can join: ' || old.visibility || ' to ' || new.visibility end);
  end if;
  return null;
end $$;
alter table public.spaces drop column if exists banner_shade;

drop index if exists public.role_categories_label_unique;
drop index if exists public.departments_label_unique;
drop index if exists public.roles_label_unique;
drop trigger if exists audit_role_categories on public.role_categories;
drop trigger if exists audit_departments on public.departments;
drop trigger if exists guard_role on public.roles;
drop function if exists private.guard_role();
-- audit_settings goes back to its milestone 1 body.
create or replace function private.audit_settings() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return null; end if;
  case tg_table_name
    when 'community_modules' then
      if new.enabled <> old.enabled then
        perform private.write_audit('module', case when new.enabled then 'Turned on ' else 'Turned off ' end || new.id);
      end if;
    when 'module_access' then
      perform private.write_audit('module', 'Changed who can use ' || new.module_id, old.rule::text || ' to ' || new.rule::text);
    when 'roles' then
      if tg_op = 'INSERT' then perform private.write_audit('role', 'Added the role ' || new.label);
      elsif new.active <> old.active then perform private.write_audit('role', case when new.active then 'Restored the role ' else 'Retired the role ' end || new.label);
      else perform private.write_audit('role', 'Edited the role ' || new.label); end if;
    else null;
  end case;
  return null;
end $$;
