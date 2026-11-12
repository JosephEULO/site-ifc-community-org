-- Undo 20261112100500_post_videos.sql. Removed videos waiting to be put back are lost, and posts
-- left with no words and no video block the undo until they're dealt with.
drop function if exists public.delete_post_video(uuid), public.restore_post_video(uuid), public.remove_post_video(uuid),
  public.replace_post_video(uuid, jsonb), private.post_for_video_change(uuid);
drop table if exists public.removed_post_media;

create or replace function private.guard_post() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.author_id <> old.author_id or new.space_id is distinct from old.space_id or new.visibility <> old.visibility
     or new.created_at <> old.created_at or new.media is distinct from old.media then
    raise exception 'An edit changes the words only.';
  end if;
  if (new.pinned <> old.pinned or new.hidden_at is distinct from old.hidden_at) and not private.can_moderate() then
    raise exception 'Only moderators and the super-admin can hide or pin posts.';
  end if;
  if new.pinned and new.hidden_at is not null then raise exception 'Restore the post before pinning it.'; end if;
  if new.body <> old.body then new.edited_at := now(); end if;
  return new;
end $$;

drop policy if exists "post as yourself where you can take part" on public.posts;
create policy "post as yourself where you can take part" on public.posts for insert
  with check (
    author_id = auth.uid() and hidden_at is null and pinned = false
    and (
      (space_id is null and visibility in ('public', 'members'))
      or (space_id is not null and private.can_participate_in_space(space_id) and visibility = private.post_visibility_for_space(space_id))
    )
  );

alter table public.posts drop constraint posts_have_content;
alter table public.posts add constraint posts_have_content check (char_length(body) > 0 or media is not null);
alter table public.posts drop column media_deleted_at, drop column media_removed_at;
