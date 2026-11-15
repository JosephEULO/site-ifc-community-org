-- Resource Library: staff edit resources and give each one a picture (Joey, 2026-11-15: "I want each resource to be
-- editable and have a Image. next to thier listing"; "Staff only is fine").
--   1. resources.image: the picture beside a listing ({ path | url, focusX, focusY, zoom }), or null.
--   2. Picture uploads for a resource (incoming/{me}/picture/resource/{id}/avatar/...): moderators and the Super Admin.
--   3. Every add, edit, picture change and removal by staff goes in the Audit log.
-- Adding, editing and removing were already staff-only ("the team adds/edits resources" policies); members browse.
-- Rollback: supabase/rollbacks/20261115140000_resource_library_edit.down.sql

alter table public.resources add column image jsonb
  constraint resources_image_shape check (image is null or (jsonb_typeof(image) = 'object' and (image ? 'path' or image ? 'url')));

create or replace function private.can_write_picture(kind text, owner text, slot text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  is_uuid boolean := coalesce(owner ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
begin
  if auth.uid() is null or slot is null or slot not in ('banner', 'avatar') then return false; end if;
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.deleted_at is not null) then return false; end if;
  case kind
    when 'profile' then return is_uuid and exists (select 1 from public.profiles p where p.id = owner::uuid and p.deleted_at is null)
      and private.can_edit_hero_owner(null, null, owner::uuid, null);
    when 'space' then return is_uuid and exists (select 1 from public.spaces s where s.id = owner::uuid)
      and private.can_edit_hero_owner(owner::uuid, null, null, null);
    when 'event' then return is_uuid and exists (select 1 from public.events e where e.id = owner::uuid)
      and private.can_edit_hero_owner(null, owner::uuid, null, null);
    when 'project' then return is_uuid and exists (select 1 from public.projects x where x.id = owner::uuid) and private.can_moderate();
    when 'hero' then return is_uuid and exists (select 1 from public.hero_sliders h where h.id = owner::uuid) and private.can_edit_hero(owner::uuid);
    when 'site' then return owner in ('home_banner', 'home_lab_card', 'lab_banner') and private.is_super_admin();
    when 'resource' then return is_uuid and exists (select 1 from public.resources r where r.id = owner::uuid) and private.can_moderate();
    else return false;
  end case;
end $$;

create function private.audit_resource() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    perform private.write_audit('content', 'Added the resource ' || new.title);
  elsif new.trashed_at is not null and old.trashed_at is null then
    perform private.write_audit('content', 'Removed the resource ' || old.title);
  elsif new.image is distinct from old.image then
    perform private.write_audit('content', case when new.image is null then 'Removed the picture of the resource ' else 'Changed the picture of the resource ' end || new.title);
  elsif (new.title, new.description, new.category_id, new.min_tier) is distinct from (old.title, old.description, old.category_id, old.min_tier) then
    perform private.write_audit('content', 'Edited the resource ' || new.title,
      case when new.title <> old.title then 'Was ' || old.title end);
  end if;
  return new;
end $$;
revoke execute on function private.audit_resource() from public;

create trigger resources_audit after insert or update on public.resources
  for each row execute function private.audit_resource();

-- Removing hides a resource from the library (its row and files are kept). A function, because a removed resource is
-- hidden from everyone but the Super Admin, so a moderator's own update couldn't finish.
create function public.remove_resource(resource uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_moderate() then raise exception 'Only the community team can remove resources.'; end if;
  update public.resources set trashed_at = now() where id = resource and trashed_at is null;
  if not found then raise exception 'This resource isn''t available.'; end if;
end $$;
revoke execute on function public.remove_resource(uuid) from public, anon;
grant execute on function public.remove_resource(uuid) to authenticated;
