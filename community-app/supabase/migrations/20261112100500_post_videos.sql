-- Videos on posts (Joey, 2026-11-12): moderators and the super-admin can replace a post's video,
-- remove it (kept, and can be put back) or delete it for good. Each change is logged with who did
-- it and when. Members still can't upload video: only the super-admin hosts video files.
-- These go through the functions below; a plain update still can't touch a post's media.
-- Undo: supabase/rollbacks/20261112100500_post_videos.down.sql

alter table public.posts
  add column media_removed_at timestamptz,
  add column media_deleted_at timestamptz;

-- A post whose only content was its video stays valid once the video is removed or deleted.
alter table public.posts drop constraint posts_have_content;
alter table public.posts add constraint posts_have_content
  check (char_length(body) > 0 or media is not null or media_removed_at is not null or media_deleted_at is not null);

-- Removed videos wait here, out of members' reach, until they're put back or deleted.
create table public.removed_post_media (
  post_id uuid primary key references public.posts (id) on delete cascade,
  media jsonb not null,
  removed_by uuid references public.profiles (id) on delete set null,
  removed_at timestamptz not null default now()
);
alter table public.removed_post_media enable row level security;
create policy "moderators see removed videos" on public.removed_post_media for select using (private.can_moderate());
revoke all on public.removed_post_media from anon, authenticated;
grant select on public.removed_post_media to authenticated;
grant all on public.removed_post_media to service_role;

-- New posts: no video files from members, and none of the moderation fields.
drop policy "post as yourself where you can take part" on public.posts;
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

-- Plain updates may not touch the moderation fields either (the functions below run as owner).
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

-- The post a moderator is acting on, locked, or an error in plain words.
create function private.post_for_video_change(post uuid) returns public.posts
language plpgsql security definer set search_path = '' as $$
declare p public.posts;
begin
  if not private.can_moderate() then raise exception 'Only moderators and the super-admin can do that.'; end if;
  select * into p from public.posts where id = post for update;
  if p.id is null or not private.can_read_post(p.visibility, p.space_id) then raise exception 'Post not found.'; end if;
  return p;
end $$;

create function public.replace_post_video(post uuid, video jsonb) returns public.posts
language plpgsql security definer set search_path = '' as $$
declare p public.posts := private.post_for_video_change(post); result public.posts;
begin
  if coalesce(p.media->>'kind', '') <> 'video' and not exists (select 1 from public.removed_post_media r where r.post_id = p.id) then
    raise exception 'This post has no video to replace.';
  end if;
  if video->>'kind' is distinct from 'video' or coalesce(btrim(video->>'alt'), '') = '' then
    raise exception 'Add the new video with a short description (alt text).';
  end if;
  delete from public.removed_post_media where post_id = p.id;
  update public.posts set media = video, media_removed_at = null where id = p.id returning * into result;
  perform private.write_audit('content', 'Replaced the video on ' || private.display_name_of(p.author_id) || '''s post', '"' || private.clip(p.body) || '"');
  return result;
end $$;

create function public.remove_post_video(post uuid) returns public.posts
language plpgsql security definer set search_path = '' as $$
declare p public.posts := private.post_for_video_change(post); result public.posts;
begin
  if coalesce(p.media->>'kind', '') <> 'video' then raise exception 'This post has no video to remove.'; end if;
  insert into public.removed_post_media (post_id, media, removed_by) values (p.id, p.media, auth.uid());
  update public.posts set media = null, media_removed_at = now() where id = p.id returning * into result;
  perform private.write_audit('content', 'Removed the video from ' || private.display_name_of(p.author_id) || '''s post', '"' || private.clip(p.body) || '"');
  return result;
end $$;

create function public.restore_post_video(post uuid) returns public.posts
language plpgsql security definer set search_path = '' as $$
declare p public.posts := private.post_for_video_change(post); kept jsonb; result public.posts;
begin
  delete from public.removed_post_media where post_id = p.id returning media into kept;
  if kept is null then raise exception 'There is no removed video to put back.'; end if;
  update public.posts set media = kept, media_removed_at = null where id = p.id returning * into result;
  perform private.write_audit('content', 'Put back the video on ' || private.display_name_of(p.author_id) || '''s post', '"' || private.clip(p.body) || '"');
  return result;
end $$;

-- For good. The file itself is deleted from video storage by the storage job (milestone 3).
create function public.delete_post_video(post uuid) returns public.posts
language plpgsql security definer set search_path = '' as $$
declare p public.posts := private.post_for_video_change(post); had_removed boolean; result public.posts;
begin
  delete from public.removed_post_media where post_id = p.id returning true into had_removed;
  if coalesce(p.media->>'kind', '') <> 'video' and not coalesce(had_removed, false) then
    raise exception 'This post has no video to delete.';
  end if;
  update public.posts
    set media = case when coalesce(media->>'kind', '') = 'video' then null else media end,
        media_removed_at = null, media_deleted_at = now()
    where id = p.id returning * into result;
  perform private.write_audit('content', 'Deleted the video on ' || private.display_name_of(p.author_id) || '''s post', '"' || private.clip(p.body) || '"');
  return result;
end $$;

grant execute on function private.post_for_video_change(uuid) to authenticated, service_role;
revoke execute on function public.replace_post_video(uuid, jsonb), public.remove_post_video(uuid),
  public.restore_post_video(uuid), public.delete_post_video(uuid) from public, anon;
grant execute on function public.replace_post_video(uuid, jsonb), public.remove_post_video(uuid),
  public.restore_post_video(uuid), public.delete_post_video(uuid) to authenticated;
