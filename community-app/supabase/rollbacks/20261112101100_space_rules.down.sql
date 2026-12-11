-- Undo 20261112101100_space_rules.sql: the access rules go back to how 20261112100100, 20261112100200,
-- 20261112100500 and 20261112100600 left them. Space switches and moderators are kept.
drop function if exists public.find_members(text, text, text, text, boolean, uuid);
drop function if exists private.member_card(public.profiles);

drop policy if exists "see events you may know about" on public.events;
create policy "see events you may know about" on public.events for select using (space_id is null or private.can_see_space(space_id));

drop policy if exists "see members of Spaces you can see" on public.space_members;
create policy "see members of Spaces you can see" on public.space_members for select
  using (private.is_super_admin() or private.is_space_member(space_id)
    or (private.space_visibility_of(space_id) in ('public', 'members') and auth.uid() is not null));

drop policy if exists "read comments on posts you can see" on public.comments;
create policy "read comments on posts you can see" on public.comments for select
  using (private.can_see_post(post_id) and (hidden_at is null or private.can_moderate()));
drop policy if exists "edit own comments, or any comment as a moderator" on public.comments;
create policy "edit own comments, or any comment as a moderator" on public.comments for update
  using (author_id = auth.uid() or private.can_moderate())
  with check (author_id = auth.uid() or private.can_moderate());

create or replace function private.guard_comment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.author_id <> old.author_id or new.post_id <> old.post_id or new.created_at <> old.created_at then
    raise exception 'An edit changes the words only.';
  end if;
  if new.hidden_at is distinct from old.hidden_at and not private.can_moderate() then
    raise exception 'Only moderators and the super-admin can hide comments.';
  end if;
  if new.body <> old.body then new.edited_at := now(); end if;
  return new;
end $$;

drop policy if exists "read posts you are allowed to" on public.posts;
create policy "read posts you are allowed to" on public.posts for select
  using (private.can_read_post(visibility, space_id) and (hidden_at is null or private.can_moderate()));
drop policy if exists "post as yourself where you can take part" on public.posts;
create policy "post as yourself where you can take part" on public.posts for insert
  with check (
    author_id = auth.uid() and hidden_at is null and pinned = false
    and media_removed_at is null and media_deleted_at is null
    and (media is null or media->>'kind' <> 'video' or private.is_super_admin())
    and (
      (space_id is null and visibility in ('public', 'members'))
      or (space_id is not null and private.can_participate_in_space(space_id) and visibility = private.post_visibility_for_space(space_id))
    )
  );
drop policy if exists "edit own posts, or any post as a moderator" on public.posts;
create policy "edit own posts, or any post as a moderator" on public.posts for update
  using (author_id = auth.uid() or private.can_moderate())
  with check (author_id = auth.uid() or private.can_moderate());

create or replace function private.guard_post() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.author_id <> old.author_id or new.space_id is distinct from old.space_id or new.visibility <> old.visibility
     or new.created_at <> old.created_at or new.media is distinct from old.media
     or new.media_removed_at is distinct from old.media_removed_at or new.media_deleted_at is distinct from old.media_deleted_at then
    raise exception 'An edit changes the words only.';
  end if;
  if (new.pinned <> old.pinned or new.hidden_at is distinct from old.hidden_at) and not private.can_moderate() then
    raise exception 'Only moderators and the super-admin can hide or pin posts.';
  end if;
  if new.pinned and new.hidden_at is not null then raise exception 'Restore the post before pinning it.'; end if;
  if new.body <> old.body then new.edited_at := now(); end if;
  return new;
end $$;

create or replace function private.can_see_post(post uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posts p
    where p.id = post and private.can_read_post(p.visibility, p.space_id) and (p.hidden_at is null or private.can_moderate())
  )
$$;

drop function if exists private.can_see_space_members(uuid);
drop function if exists private.can_moderate_post(uuid);
drop function if exists private.can_moderate_space(uuid);
drop function if exists private.space_module_on(uuid, text);
