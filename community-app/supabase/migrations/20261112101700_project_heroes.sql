-- Phase 2: banner slides on Projects and Challenges (Joey, 2026-11-12, "Add slides to both").
--   * A hero can now belong to a project or a challenge (one table: projects.kind tells them apart).
--   * Who edits its slides: whoever may edit the project, that is community moderators and Super Admins
--     (a project's lead who isn't a moderator can't). Slider Revolution stays Super Admin only and
--     video uploads stay Super Admin only (guard_hero_slider, guard_hero_slide, unchanged in that).
--   * Seen wherever the project can be seen; logged like every other banner ("Added a slide to the
--     banner of Night Bus", area project).
--   * No new table, so no new grants beyond the one column a slider row may be created with.
-- Undo: supabase/rollbacks/20261112101700_project_heroes.down.sql

alter table public.hero_sliders add column project_id uuid unique references public.projects (id) on delete cascade;
alter table public.hero_sliders drop constraint one_owner;
alter table public.hero_sliders add constraint one_owner check (num_nonnulls(space_id, event_id, profile_id, site_slot, project_id) = 1);

create or replace function private.can_edit_hero(slider uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when private.is_super_admin() then true
      when h.site_slot is not null then false
      when h.space_id is not null then private.can_moderate() or private.is_space_moderator(h.space_id)
      when h.event_id is not null then private.can_moderate() or exists (
        select 1 from public.events e where e.id = h.event_id
          and (e.created_by = auth.uid() or (e.space_id is not null and private.is_space_moderator(e.space_id))))
      when h.profile_id is not null then private.can_moderate() or h.profile_id = auth.uid()
      when h.project_id is not null then private.can_moderate()
      else false end
    from public.hero_sliders h where h.id = slider), false)
$$;

-- Before the row exists, now with the project. (The four-argument version stays for older callers.)
create function private.can_edit_hero_owner(space uuid, event uuid, profile uuid, site text, project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when project is null then private.can_edit_hero_owner(space, event, profile, site)
    when auth.uid() is null then false
    when num_nonnulls(space, event, profile, site) > 0 then false
    else private.can_moderate() end
$$;

create function private.can_see_hero_owner(space uuid, event uuid, project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when project is not null then exists (select 1 from public.projects p where p.id = project and (p.space_id is null or private.can_see_space(p.space_id)))
    else private.can_see_hero_owner(space, event) end
$$;

create or replace function private.can_see_hero(slider uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_hero_owner(h.space_id, h.event_id, h.project_id) from public.hero_sliders h where h.id = slider), false)
$$;

create or replace function private.hero_label(slider uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when h.space_id is not null then 'the banner of ' || (select s.name from public.spaces s where s.id = h.space_id)
      when h.event_id is not null then 'the banner of ' || (select e.title from public.events e where e.id = h.event_id)
      when h.project_id is not null then 'the banner of ' || (select p.title from public.projects p where p.id = h.project_id)
      when h.profile_id is not null then 'the banner of ' || private.display_name_of(h.profile_id)
      when h.site_slot = 'home_banner' then 'the Home page banner'
      else 'the Indie Film Lab page banner' end
    from public.hero_sliders h where h.id = slider), 'a banner')
$$;

create or replace function private.hero_area(slider uuid) returns public.audit_area
language sql stable security definer set search_path = '' as $$
  select case
    when h.space_id is not null then 'space'::public.audit_area
    when h.event_id is not null then 'event'::public.audit_area
    when h.project_id is not null then 'project'::public.audit_area
    when h.profile_id is not null then 'member'::public.audit_area
    else 'site'::public.audit_area end
  from public.hero_sliders h where h.id = slider
$$;

create or replace function private.guard_hero_slider() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if tg_op = 'UPDATE' and (new.id <> old.id
     or new.space_id is distinct from old.space_id or new.event_id is distinct from old.event_id
     or new.profile_id is distinct from old.profile_id or new.site_slot is distinct from old.site_slot
     or new.project_id is distinct from old.project_id) then
    raise exception 'That can''t be changed.';
  end if;
  -- Slider Revolution loads someone else's script on the page: Super Admins only.
  if (case when tg_op = 'INSERT' then new.mode <> 'native' or new.slider_revolution_key is not null
           else new.mode <> old.mode or new.slider_revolution_key is distinct from old.slider_revolution_key end)
     and not private.is_super_admin() then
    raise exception 'Only Super Admins can set up Slider Revolution.';
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;

drop policy "heroes are public where their owner is" on public.hero_sliders;
create policy "heroes are public where their owner is" on public.hero_sliders for select
  using (private.can_see_hero_owner(space_id, event_id, project_id));
drop policy "who can change the banner sets up its slider" on public.hero_sliders;
create policy "who can change the banner sets up its slider" on public.hero_sliders for insert
  with check (private.can_edit_hero_owner(space_id, event_id, profile_id, site_slot, project_id));

grant insert (project_id) on public.hero_sliders to authenticated;
