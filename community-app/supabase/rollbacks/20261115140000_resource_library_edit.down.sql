-- Undoes 20261115140000_resource_library_edit.sql. Resource pictures already chosen are dropped from the listings
-- (the files stay in storage).
drop function if exists public.remove_resource(uuid);
drop trigger if exists resources_audit on public.resources;
drop function if exists private.audit_resource();
alter table public.resources drop column if exists image;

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
    else return false;
  end case;
end $$;

