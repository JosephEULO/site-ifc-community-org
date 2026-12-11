-- Undo 20261118200000_front_site_hero: the front site goes back to its own header (a missing header counts as its own),
-- the header settings go, and the 'front_banner' upload slot closes. Pictures already uploaded stay in storage.
-- The guard goes back to file 70's (sections only), and the upload check to file 20261115140000's.
create or replace function private.guard_front_site_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; turned text[] := '{}';
begin
  for k, v in select * from jsonb_each(new.sections) loop
    if k not in ('about', 'how', 'lab', 'events', 'community', 'preview', 'join') then
      raise exception 'Unknown front site section: %', k;
    end if;
    if jsonb_typeof(v) <> 'boolean' then raise exception 'Each front site section is on or off (true or false).'; end if;
  end loop;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  if new.sections is distinct from old.sections then
    select coalesce(array_agg(x.k || case when coalesce((new.sections ->> x.k)::boolean, true) then ' on' else ' off' end order by x.n), '{}')
      into turned
      from unnest(array['about', 'how', 'lab', 'events', 'community', 'preview', 'join']) with ordinality as x(k, n)
      where coalesce((new.sections ->> x.k)::boolean, true) is distinct from coalesce((old.sections ->> x.k)::boolean, true);
    if auth.uid() is not null and cardinality(turned) > 0 then
      perform private.write_audit('site', 'Changed the front site sections', array_to_string(turned, ', '));
    end if;
  end if;
  return new;
end $$;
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

drop function if exists private.front_site_hero_words(jsonb);
drop function if exists private.front_site_hero_problem(jsonb);
drop function if exists private.front_site_picture_problem(jsonb, boolean);
alter table public.front_site_settings drop constraint if exists front_site_hero_is_an_object;
alter table public.front_site_settings drop column if exists hero;
