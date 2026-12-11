-- Phase 2: the rules for the prototype changes of 2026-11-12 (Joey).
--   1. Super Admins rename roles and move them between categories and departments; departments and
--      categories can be renamed. Members keep their roles (the id never changes). Logged.
--   2. Banner gradients: Space banners (who can change Space pictures can change it), and the site
--      banners on Home and the Indie Film Lab page (Super Admins only). Logged.
--   3. Events, Projects and Challenges: moderators and Super Admins create and edit them, including
--      dates, pictures and status. No delete for anyone through the API. Logged.
--   4. Reels: several per profile, YouTube or Vimeo links only; only Super Admins add an uploaded file.
-- Undo: supabase/rollbacks/20261112100600_banners_content_reels.down.sql

alter type public.audit_area add value if not exists 'site';
alter type public.audit_area add value if not exists 'project';

-- 1. Roles ------------------------------------------------------------------------------------------

-- Every category keeps at least one role on offer (the app checks this too).
create function private.guard_role() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.id <> old.id then raise exception 'A role''s id can''t change: members who hold it would lose it.'; end if;
  if old.active and (not new.active or new.category_id <> old.category_id)
     and not exists (select 1 from public.roles r where r.category_id = old.category_id and r.active and r.id <> old.id) then
    raise exception 'Each category needs at least one role on offer.';
  end if;
  return new;
end $$;
create trigger guard_role before update on public.roles for each row execute function private.guard_role();

create or replace function private.audit_settings() returns trigger
language plpgsql set search_path = '' as $$
declare
  changes text[] := '{}';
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
      else
        if new.label <> old.label then changes := changes || ('Name: ' || old.label || ' → ' || new.label); end if;
        if new.category_id <> old.category_id then changes := changes || ('Category: ' || old.category_id || ' → ' || new.category_id); end if;
        if new.department_id is distinct from old.department_id then
          changes := changes || ('Department: ' || coalesce(old.department_id, 'none') || ' → ' || coalesce(new.department_id, 'none'));
        end if;
        perform private.write_audit('role', 'Changed the role ' || old.label,
          case when cardinality(changes) > 0 then array_to_string(changes, '. ') || '. Members who hold it keep it.' end);
      end if;
    when 'departments' then
      if tg_op = 'UPDATE' and new.label <> old.label then
        perform private.write_audit('role', 'Renamed the department ' || old.label, old.label || ' → ' || new.label);
      end if;
    when 'role_categories' then
      if tg_op = 'UPDATE' and new.label <> old.label then
        perform private.write_audit('role', 'Renamed the category ' || old.label, old.label || ' → ' || new.label);
      end if;
    else null;
  end case;
  return null;
end $$;
create trigger audit_departments after update on public.departments for each row execute function private.audit_settings();
create trigger audit_role_categories after update on public.role_categories for each row execute function private.audit_settings();

-- Names stay unique, ignoring case.
create unique index roles_label_unique on public.roles (lower(label));
create unique index departments_label_unique on public.departments (lower(label));
create unique index role_categories_label_unique on public.role_categories (lower(label));

-- 2. Banner gradients -------------------------------------------------------------------------------

alter table public.spaces add column banner_shade smallint not null default 35 check (banner_shade between 0 and 80);
comment on column public.spaces.banner_shade is 'Strength of the dark gradient over the banner, 0 to 80 (Joey, 2026-11-12).';

-- Space pictures and the banner gradient are open to whoever may change Space pictures; the rest
-- of a Space's details stay Super Admin only.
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

-- The site's own pictures: the Home banner, the Lab card on Home, and the Indie Film Lab page banner.
create table public.site_images (
  slot text primary key check (slot in ('home_banner', 'home_lab_card', 'lab_banner')),
  picture jsonb,
  shade smallint check (shade between 0 and 80),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint only_banners_have_a_gradient check ((slot = 'home_lab_card') = (shade is null))
);
insert into public.site_images (slot, shade) values ('home_banner', 35), ('home_lab_card', null), ('lab_banner', 35);

create function private.touch_site_image() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.slot <> old.slot then raise exception 'That can''t be changed.'; end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;

create function private.audit_site_image() returns trigger
language plpgsql set search_path = '' as $$
declare
  what text := case new.slot when 'home_banner' then 'the Home page banner' when 'home_lab_card' then 'the Indie Film Lab picture on the Home page' else 'the Indie Film Lab page banner' end;
begin
  if not private.from_app_user() then return null; end if;
  if new.picture is distinct from old.picture then
    perform private.write_audit('site', case when new.picture is null then 'Removed ' else 'Changed ' end || what);
  end if;
  if new.shade is distinct from old.shade then
    perform private.write_audit('site', 'Changed the gradient on ' || what, old.shade || '% → ' || new.shade || '%');
  end if;
  return null;
end $$;
create trigger touch_site_image before update on public.site_images for each row execute function private.touch_site_image();
create trigger audit_site_image after update on public.site_images for each row execute function private.audit_site_image();

alter table public.site_images enable row level security;
create policy "site pictures are public" on public.site_images for select using (true);
create policy "only the super-admin changes site pictures" on public.site_images for update
  using (private.is_super_admin()) with check (private.is_super_admin());

-- 3. Events, Projects and Challenges ---------------------------------------------------------------

create type public.event_kind as enum ('workshop', 'screening', 'meetup', 'rough_cuts');
create type public.event_status as enum ('scheduled', 'postponed', 'cancelled');
create type public.project_kind as enum ('project', 'challenge');
create type public.project_status as enum ('open', 'closed');

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 100),
  kind public.event_kind not null,
  starts_at timestamptz not null,
  location text not null check (char_length(location) between 2 and 100),
  space_id uuid references public.spaces (id) on delete set null,
  summary text not null check (char_length(summary) between 10 and 200),
  description text not null default '' check (char_length(description) <= 6000),
  banner jsonb,
  image jsonb,
  status public.event_status not null default 'scheduled',
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index events_starts_at on public.events (starts_at);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 100),
  kind public.project_kind not null,
  stage text not null check (char_length(stage) between 2 and 40),
  summary text not null check (char_length(summary) between 10 and 300),
  looking_for text[] not null default '{}' check (cardinality(looking_for) <= 8),
  deadline date,
  space_id uuid references public.spaces (id) on delete set null,
  still jsonb,
  status public.project_status not null default 'open',
  owner_id uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Who made it, and when, never change; the change time is kept.
create function private.guard_content() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.id <> old.id or new.created_at <> old.created_at
     or to_jsonb(new) -> 'created_by' is distinct from to_jsonb(old) -> 'created_by'
     or to_jsonb(new) -> 'owner_id' is distinct from to_jsonb(old) -> 'owner_id' then
    raise exception 'That can''t be changed.';
  end if;
  new.updated_at := now();
  return new;
end $$;

create function private.audit_content() returns trigger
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

create trigger guard_event before update on public.events for each row execute function private.guard_content();
create trigger audit_event after insert or update on public.events for each row execute function private.audit_content();
create trigger guard_project before update on public.projects for each row execute function private.guard_content();
create trigger audit_project after insert or update on public.projects for each row execute function private.audit_content();

alter table public.events enable row level security;
alter table public.projects enable row level security;

create policy "see events you may know about" on public.events for select using (space_id is null or private.can_see_space(space_id));
create policy "moderators and the super-admin create events" on public.events for insert
  with check (private.can_moderate() and created_by = auth.uid());
-- The event's creator and its Space's moderators keep the right to edit it, as before.
create policy "moderators, creators and Space moderators edit events" on public.events for update
  using (private.can_moderate() or created_by = auth.uid() or (space_id is not null and private.is_space_moderator(space_id)))
  with check (private.can_moderate() or created_by = auth.uid() or (space_id is not null and private.is_space_moderator(space_id)));

create policy "see projects you may know about" on public.projects for select using (space_id is null or private.can_see_space(space_id));
create policy "moderators and the super-admin create projects" on public.projects for insert
  with check (private.can_moderate() and owner_id = auth.uid());
create policy "moderators and the super-admin edit projects" on public.projects for update
  using (private.can_moderate()) with check (private.can_moderate());

-- 4. Reels ------------------------------------------------------------------------------------------

-- A YouTube or Vimeo link (the same forms the app reads in src/core/richtext/embeds.ts).
create function private.is_reel_link(url text) returns boolean
language sql immutable set search_path = '' as $$
  select url ~ '^https://((www|m)\.)?youtube\.com/(watch\?([^#]*&)?v=|shorts/|live/|embed/)[A-Za-z0-9_-]{11}([?&#/].*)?$'
      or url ~ '^https://youtu\.be/[A-Za-z0-9_-]{11}([?#].*)?$'
      or url ~ '^https://(www\.)?vimeo\.com/((channels/[^/]+|groups/[^/]+/videos)/)?[0-9]{5,12}(/[0-9a-f]{6,20})?/?([?#].*)?$'
      or url ~ '^https://player\.vimeo\.com/video/[0-9]{5,12}/?([?#].*)?$'
$$;

create table public.profile_reels (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  section text not null check (section in ('acting-reel', 'demo-reel')),
  position smallint not null check (position between 1 and 6),
  video_url text check (video_url is null or private.is_reel_link(video_url)),
  -- An uploaded file in storage. Only Super Admins add one (Joey, 2026-11-12).
  upload_path text check (upload_path is null or char_length(upload_path) between 1 and 300),
  title text not null check (char_length(title) between 1 and 100),
  length text check (char_length(length) <= 10),
  created_at timestamptz not null default now(),
  unique (profile_id, section, position),
  constraint a_link_or_a_file check ((video_url is null) <> (upload_path is null))
);

create function private.guard_reel() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if tg_op = 'UPDATE' and new.profile_id <> old.profile_id then raise exception 'That can''t be changed.'; end if;
  if new.upload_path is not null and (tg_op = 'INSERT' or new.upload_path is distinct from old.upload_path)
     and not private.is_super_admin() then
    raise exception 'Only Super Admins can upload a reel file. Link a YouTube or Vimeo video instead.';
  end if;
  return new;
end $$;
create trigger guard_reel before insert or update on public.profile_reels for each row execute function private.guard_reel();

alter table public.profile_reels enable row level security;
create policy "reels are public" on public.profile_reels for select using (true);
create policy "own reels, or anyone's for the super-admin" on public.profile_reels for all
  using (profile_id = auth.uid() or private.is_super_admin()) with check (profile_id = auth.uid() or private.is_super_admin());

-- API access (row-level security above decides row by row) -----------------------------------------

-- Supabase gives new tables to the API roles by default (its "auto-expose"), so start these from
-- nothing too, as 20261112100400_api_grants.sql does for the rest.
revoke all on public.site_images, public.events, public.projects, public.profile_reels from anon, authenticated;
grant select on public.site_images, public.events, public.projects, public.profile_reels to anon, authenticated;
grant update on public.site_images to authenticated;
grant insert, update on public.events, public.projects to authenticated;
grant insert, update, delete on public.profile_reels to authenticated;
