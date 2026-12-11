-- Phase 2: the Admin tab on Spaces, Events and Projects, and About editing (Joey, 2026-11-12).
--   * Spaces: the Space's own moderators and community moderators may now change the About text
--     (description) and whether the Space picture is drawn over the banner (show_avatar), as well as the
--     banner, picture and gradient they could already change. Name, slug, visibility, kind, tagline and
--     everything else stay Super Admin only.
--   * Events: whether the event picture is drawn over the banner (show_avatar). Whoever may already edit
--     an event (its creator, its Space's moderators, community moderators and Super Admins) may change it.
--   * Projects and Challenges get an About text (description), rich text like event details. Whoever may
--     already edit them (community moderators and Super Admins) may change it.
--   * Each About change and each picture switch is its own line in the audit log:
--     "Edited About for Crew Call", "Turned off the Space picture on the banner of Crew Call".
-- Undo: supabase/rollbacks/20261112101500_page_admin.down.sql

alter table public.spaces add column show_avatar boolean not null default true;
comment on column public.spaces.show_avatar is 'Draw the Space picture over the banner (default on). Space moderators, community moderators and Super Admins change it.';

alter table public.events add column show_avatar boolean not null default true;
comment on column public.events.show_avatar is 'Draw the event picture over the banner (default on).';

alter table public.projects add column description text not null default '' check (char_length(description) <= 6000);
comment on column public.projects.description is 'The About text of a project or challenge (rich text, see check_rich_text).';

-- The same cleaning and limits as event details (20261112101000_rich_text.sql).
create trigger check_rich_text before insert or update of description on public.projects
  for each row execute function private.check_rich_text('description', '2000', 'Project details');

-- Spaces: what a Space's moderators and community moderators may change. (The update policy already
-- lets only them and Super Admins update a Space at all.)
create or replace function private.guard_space() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.id <> old.id or new.kind <> old.kind or new.created_at <> old.created_at then raise exception 'That can''t be changed.'; end if;
  if not private.is_super_admin()
     and (to_jsonb(new) - 'cover' - 'icon' - 'banner_shade' - 'description' - 'show_avatar')
      <> (to_jsonb(old) - 'cover' - 'icon' - 'banner_shade' - 'description' - 'show_avatar') then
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
  if new.banner_shade <> old.banner_shade then
    perform private.write_audit('space', 'Changed the banner gradient of ' || new.name, old.banner_shade || '% → ' || new.banner_shade || '%');
  end if;
  if new.description <> old.description then perform private.write_audit('space', 'Edited About for ' || new.name); end if;
  if new.show_avatar <> old.show_avatar then
    perform private.write_audit('space', case when new.show_avatar then 'Turned on' else 'Turned off' end || ' the Space picture on the banner of ' || new.name);
  end if;
  if (to_jsonb(new) - 'cover' - 'icon' - 'banner_shade' - 'description' - 'show_avatar')
   <> (to_jsonb(old) - 'cover' - 'icon' - 'banner_shade' - 'description' - 'show_avatar') then
    perform private.write_audit('space', 'Edited the Space ' || new.name,
      case when new.visibility <> old.visibility then 'Who can join: ' || old.visibility || ' to ' || new.visibility end);
  end if;
  return null;
end $$;

-- Events and projects: the About text and the picture switch get lines of their own; every other
-- change is listed as before.
create or replace function private.audit_content() returns trigger
language plpgsql set search_path = '' as $$
declare
  changes text[] := '{}';
  a jsonb;
  b jsonb;
  k text;
  label text;
  area public.audit_area := case when tg_table_name = 'events' then 'event'::public.audit_area else 'project'::public.audit_area end;
begin
  if not private.from_app_user() then return null; end if;
  if tg_table_name = 'events' then
    if tg_op = 'INSERT' then perform private.write_audit('event', 'Created the event ' || new.title); return null; end if;
  else
    if tg_op = 'INSERT' then perform private.write_audit('project', 'Created the ' || new.kind || ' ' || new.title); return null; end if;
  end if;
  a := to_jsonb(old) - 'updated_at';
  b := to_jsonb(new) - 'updated_at';
  if a -> 'description' is distinct from b -> 'description' then
    perform private.write_audit(area, 'Edited About for ' || new.title);
  end if;
  if a -> 'show_avatar' is distinct from b -> 'show_avatar' then
    perform private.write_audit(area, case when (b ->> 'show_avatar')::boolean then 'Turned on' else 'Turned off' end || ' the picture on the banner of ' || new.title);
  end if;
  a := a - 'description' - 'show_avatar';
  b := b - 'description' - 'show_avatar';
  for k in select jsonb_object_keys(b) loop
    if a -> k is distinct from b -> k then
      label := case k when 'starts_at' then 'date and time' when 'space_id' then 'Space' when 'looking_for' then 'looking for'
        when 'banner' then 'banner' when 'image' then 'picture' when 'still' then 'picture' when 'location' then 'place' else k end;
      changes := changes || label;
    end if;
  end loop;
  if cardinality(changes) = 0 then return null; end if;
  if tg_table_name = 'events' then
    perform private.write_audit('event', 'Edited the event ' || old.title,
      'Changed the ' || array_to_string(array(select c from unnest(changes) c order by c), ', ') || case when new.status <> old.status then '. Now: ' || new.status else '' end);
  else
    perform private.write_audit('project', 'Edited the ' || old.kind || ' ' || old.title,
      'Changed the ' || array_to_string(array(select c from unnest(changes) c order by c), ', ') || case when new.status <> old.status then '. Now: ' || new.status else '' end);
  end if;
  return null;
end $$;
