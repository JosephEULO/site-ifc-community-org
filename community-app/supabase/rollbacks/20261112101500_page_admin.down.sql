-- Undo 20261112101500_page_admin.sql: guard_space, audit_space and audit_content go back to how
-- 20261112100600_banners_content_reels.sql left them, and the new columns go.
drop trigger if exists check_rich_text on public.projects;
alter table public.projects drop column if exists description;
alter table public.events drop column if exists show_avatar;
alter table public.spaces drop column if exists show_avatar;

create or replace function private.guard_space() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.id <> old.id or new.kind <> old.kind or new.created_at <> old.created_at then raise exception 'That can''t be changed.'; end if;
  if not private.is_super_admin() and (to_jsonb(new) - 'cover' - 'icon' - 'banner_shade') <> (to_jsonb(old) - 'cover' - 'icon' - 'banner_shade') then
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
  if (to_jsonb(new) - 'cover' - 'icon' - 'banner_shade') <> (to_jsonb(old) - 'cover' - 'icon' - 'banner_shade') then
    perform private.write_audit('space', 'Edited the Space ' || new.name,
      case when new.visibility <> old.visibility then 'Who can join: ' || old.visibility || ' to ' || new.visibility end);
  end if;
  return null;
end $$;

create or replace function private.audit_content() returns trigger
language plpgsql set search_path = '' as $$
declare
  changes text[] := '{}';
  a jsonb;
  b jsonb;
  k text;
  label text;
begin
  if not private.from_app_user() then return null; end if;
  if tg_table_name = 'events' then
    if tg_op = 'INSERT' then perform private.write_audit('event', 'Created the event ' || new.title); return null; end if;
  else
    if tg_op = 'INSERT' then perform private.write_audit('project', 'Created the ' || new.kind || ' ' || new.title); return null; end if;
  end if;
  a := to_jsonb(old) - 'updated_at';
  b := to_jsonb(new) - 'updated_at';
  for k in select jsonb_object_keys(b) loop
    if a -> k is distinct from b -> k then
      label := case k when 'starts_at' then 'date and time' when 'space_id' then 'Space' when 'looking_for' then 'looking for'
        when 'banner' then 'banner' when 'image' then 'picture' when 'still' then 'picture' when 'location' then 'place' when 'description' then 'details' else k end;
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
