-- Phase 2, milestone 3: Spaces with real permissions.
--   1. Per-Space switches (Admin, Spaces) now hold in the database, not just the screens:
--        activity      off: nobody posts there, and its posts, comments and reactions are out of reach
--                      for members (the Space's moderators, community moderators and Super Admins keep
--                      them, so reports can still be handled); nothing is deleted;
--        members_list  off: only Super Admins see who is in the Space (everyone still sees their own
--                      membership);
--        events        off: the Space's events are out of reach except for whoever may manage them.
--   2. Space moderators (Joey, option B): in the Spaces they moderate they hide and restore posts and
--      comments and handle reports (20261112101300_reports.sql), and add and remove members in their
--      private Spaces (already allowed, never the Lab). They don't edit other people's words or pin:
--      those stay with community moderators and Super Admins.
--   3. Role filters (plan, section 2g): find_members() searches the member directory or one Space's member
--      list by role, category, department or words, under the same privacy rules: a private Space's list
--      stays private, signed-out visitors get profile cards only (20261112100800) and can't search by
--      what a card leaves out, and switched-off directories and lists return nothing.
-- Undo: supabase/rollbacks/20261112101100_space_rules.down.sql

-- Helpers ---------------------------------------------------------------------------------------------

create function private.space_module_on(space uuid, module text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.space_modules m where m.space_id = space and m.module_id = module), true)
$$;

-- Community moderators and Super Admins anywhere; a Space's own moderators inside it.
create function private.can_moderate_space(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_moderate() or (space is not null and private.is_space_moderator(space))
$$;

create function private.can_moderate_post(post uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_moderate() or exists (
    select 1 from public.posts p where p.id = post and p.space_id is not null and private.is_space_moderator(p.space_id))
$$;

-- A post as this viewer may see it: readable, its Space's activity on (or they moderate there), and not
-- hidden unless they moderate there.
create or replace function private.can_see_post(post uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posts p
    where p.id = post and private.can_read_post(p.visibility, p.space_id)
      and (p.space_id is null or private.space_module_on(p.space_id, 'activity') or private.can_moderate_space(p.space_id))
      and (p.hidden_at is null or private.can_moderate_space(p.space_id))
  )
$$;

-- Whether the viewer may see who is in a Space (the space_members rule below, for one Space).
create function private.can_see_space_members(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin()
    or (private.space_module_on(space, 'members_list')
      and (private.is_space_member(space)
        or (private.space_visibility_of(space) in ('public', 'members') and auth.uid() is not null)))
$$;

grant execute on function private.space_module_on(uuid, text), private.can_moderate_space(uuid), private.can_moderate_post(uuid),
  private.can_see_space_members(uuid) to anon, authenticated, service_role;

-- 1 and 2. Posts ----------------------------------------------------------------------------------------

drop policy "read posts you are allowed to" on public.posts;
create policy "read posts you are allowed to" on public.posts for select
  using (private.can_read_post(visibility, space_id)
    and (space_id is null or private.space_module_on(space_id, 'activity') or private.can_moderate_space(space_id))
    and (hidden_at is null or private.can_moderate_space(space_id)));

drop policy "post as yourself where you can take part" on public.posts;
create policy "post as yourself where you can take part" on public.posts for insert
  with check (
    author_id = auth.uid() and hidden_at is null and pinned = false
    and media_removed_at is null and media_deleted_at is null
    and (media is null or media->>'kind' <> 'video' or private.is_super_admin())
    and (
      (space_id is null and visibility in ('public', 'members'))
      or (space_id is not null and private.can_participate_in_space(space_id) and private.space_module_on(space_id, 'activity')
        and visibility = private.post_visibility_for_space(space_id))
    )
  );

drop policy "edit own posts, or any post as a moderator" on public.posts;
create policy "edit own posts, or any post as a moderator" on public.posts for update
  using (author_id = auth.uid() or private.can_moderate_space(space_id))
  with check (author_id = auth.uid() or private.can_moderate_space(space_id));

-- The milestone 1 guard (20261112100500), plus: a Space's moderators may hide and restore posts in their
-- Space, and nothing else of other people's.
create or replace function private.guard_post() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.author_id <> old.author_id or new.space_id is distinct from old.space_id or new.visibility <> old.visibility
     or new.created_at <> old.created_at or new.media is distinct from old.media
     or new.media_removed_at is distinct from old.media_removed_at or new.media_deleted_at is distinct from old.media_deleted_at then
    raise exception 'An edit changes the words only.';
  end if;
  if new.hidden_at is distinct from old.hidden_at and not private.can_moderate_space(old.space_id) then
    raise exception 'Only moderators and the super-admin can hide or pin posts.';
  end if;
  -- Unpinning comes with hiding, so a Space moderator can hide a pinned post.
  if new.pinned <> old.pinned and not private.can_moderate() and not (not new.pinned and new.hidden_at is not null) then
    raise exception 'Only moderators and the super-admin can hide or pin posts.';
  end if;
  if new.pinned and new.hidden_at is not null then raise exception 'Restore the post before pinning it.'; end if;
  if new.body <> old.body and old.author_id <> auth.uid() and not private.can_moderate() then
    raise exception 'Space moderators can hide and restore posts, not change their words.';
  end if;
  if new.body <> old.body then new.edited_at := now(); end if;
  return new;
end $$;

-- Comments -----------------------------------------------------------------------------------------------

drop policy "read comments on posts you can see" on public.comments;
create policy "read comments on posts you can see" on public.comments for select
  using (private.can_see_post(post_id) and (hidden_at is null or private.can_moderate_post(post_id)));

drop policy "edit own comments, or any comment as a moderator" on public.comments;
create policy "edit own comments, or any comment as a moderator" on public.comments for update
  using (author_id = auth.uid() or private.can_moderate_post(post_id))
  with check (author_id = auth.uid() or private.can_moderate_post(post_id));

create or replace function private.guard_comment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.author_id <> old.author_id or new.post_id <> old.post_id or new.created_at <> old.created_at then
    raise exception 'An edit changes the words only.';
  end if;
  if new.hidden_at is distinct from old.hidden_at and not private.can_moderate_post(old.post_id) then
    raise exception 'Only moderators and the super-admin can hide comments.';
  end if;
  if new.body <> old.body and old.author_id <> auth.uid() and not private.can_moderate() then
    raise exception 'Space moderators can hide and restore comments, not change their words.';
  end if;
  if new.body <> old.body then new.edited_at := now(); end if;
  return new;
end $$;

-- Members lists -------------------------------------------------------------------------------------------

drop policy "see members of Spaces you can see" on public.space_members;
create policy "see members of Spaces you can see" on public.space_members for select
  using (profile_id = auth.uid() or private.can_see_space_members(space_id));

-- Events --------------------------------------------------------------------------------------------------

drop policy "see events you may know about" on public.events;
create policy "see events you may know about" on public.events for select
  using (space_id is null or (private.can_see_space(space_id)
    and (private.space_module_on(space_id, 'events') or private.can_moderate_space(space_id) or created_by = auth.uid())));

-- 3. Member directory and Space member lists, with role filters --------------------------------------------

-- A member as a card (what a visitor may read), plus the rest for whoever may see the full profile.
create function private.member_card(p public.profiles) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar,
      'platform_role', p.platform_role,
      'profile_roles', coalesce((select jsonb_agg(jsonb_build_object('role_id', pr.role_id, 'rank', pr.rank, 'display_label', pr.display_label) order by pr.rank)
        from public.profile_roles pr where pr.profile_id = p.id), '[]'))
    || case when private.sees_full_profile(p.id) then jsonb_build_object('location', p.location, 'pronouns', p.pronouns,
         'open_to_collaborate', p.open_to_collaborate, 'created_at', p.created_at) else '{}'::jsonb end
$$;

-- The directory (space null), or one Space's members, A to Z by name. Filters match any of a member's
-- roles, or only their primary role. Null when the viewer may not see that list; an empty list when the
-- directory is switched off.
create function public.find_members(role text default null, category text default null, department text default null,
  query text default null, primary_only boolean default false, space uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := lower(btrim(coalesce(query, '')));
  signed_in boolean := auth.uid() is not null;
begin
  if space is not null then
    if not private.can_see_space(space) or not private.can_see_space_members(space) then return null; end if;
  elsif not coalesce((select m.enabled from public.community_modules m where m.id = 'members'), true) then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(private.member_card(x.prof) order by x.display_name, x.handle) from (
    select p as prof, p.display_name, p.handle from public.profiles p
    where p.deleted_at is null
      and (space is null or exists (select 1 from public.space_members sm where sm.space_id = space and sm.profile_id = p.id))
      and (role is null and category is null and department is null or exists (
        select 1 from public.profile_roles pr join public.roles r on r.id = pr.role_id
        where pr.profile_id = p.id and (not primary_only or pr.rank = 1)
          and (role is null or r.id = role) and (category is null or r.category_id = category)
          and (department is null or r.department_id = department)))
      and (q = '' or lower(p.display_name) like '%' || q || '%' or lower(p.handle::text) like '%' || q || '%'
        -- Visitors can't search by what their card leaves out, such as a location.
        or (signed_in or private.profile_is_public(p.id)) and lower(p.location) like '%' || q || '%'
        or exists (
          select 1 from public.profile_roles pr join public.roles r on r.id = pr.role_id join public.role_categories c on c.id = r.category_id
          where pr.profile_id = p.id and (not primary_only or pr.rank = 1)
            and (lower(r.label) like '%' || q || '%' or lower(c.label) like '%' || q || '%' or lower(coalesce(pr.display_label, '')) like '%' || q || '%'
              or exists (select 1 from unnest(r.aliases || r.display_labels) a where lower(a) like '%' || q || '%'))))
    order by p.display_name, p.handle
    limit 500) x), '[]'::jsonb);
end $$;

revoke execute on function public.find_members(text, text, text, text, boolean, uuid) from public;
grant execute on function public.find_members(text, text, text, text, boolean, uuid) to anon, authenticated;
