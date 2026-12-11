-- Undo 20261112101800_media_storage.sql. The storage rules and the media tables go. Buckets are removed
-- only when they're empty: files are never deleted from here (on Supabase they're removed through the
-- Storage API, so nothing is left behind in file storage). Empty them first if the buckets must go too.
-- Videos on Cloudflare Stream aren't touched; their list (public.stream_videos) is dropped.

drop policy if exists "media: upload your own images into incoming" on storage.objects;
drop policy if exists "media: see your own uploads in incoming" on storage.objects;
drop policy if exists "media: cancel your own uploads in incoming" on storage.objects;
drop policy if exists "media: post pictures for the author and the post's readers" on storage.objects;
drop policy if exists "media: delete your own unused post pictures" on storage.objects;
drop policy if exists "media: portfolio stills for whoever sees the full profile" on storage.objects;
drop policy if exists "media: delete your own portfolio stills" on storage.objects;
drop policy if exists "media: banners and pictures are public" on storage.objects;
drop policy if exists "media: delete a banner or picture you may change" on storage.objects;
drop policy if exists "media: originals for the Super Admin only" on storage.objects;
drop policy if exists "media: the Super Admin deletes originals" on storage.objects;

-- Supabase blocks direct deletes from storage tables unless storage.allow_delete_query is on; it is
-- switched on for this one statement only (plain PostgreSQL ignores the setting).
do $$
begin
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.buckets b
  where b.id in ('incoming', 'post-images', 'portfolio', 'pictures', 'originals')
    and not exists (select 1 from storage.objects o where o.bucket_id = b.id);
end $$;

drop function if exists public.video_link_site(text);
drop function if exists public.can_upload_video();
drop function if exists public.can_play_video(text);
drop table if exists public.stream_videos;
drop function if exists private.can_play_video(text);
drop function if exists private.audit_stream_video();
drop function if exists private.guard_stream_video();

drop trigger if exists sync_post_files on public.posts;
drop trigger if exists check_post_media on public.posts;
drop function if exists private.sync_post_files();
drop function if exists private.check_post_media();
drop table if exists public.post_files;

drop function if exists private.can_delete_picture_file(text);
drop function if exists private.can_read_portfolio_file(text);
drop function if exists private.can_delete_post_file(text);
drop function if exists private.can_read_post_file(text);
drop function if exists private.post_media_problems(jsonb, uuid);
drop function if exists private.post_media_paths(jsonb);
drop function if exists public.can_upload_media(text);
drop function if exists private.can_upload_media(text);
drop function if exists private.can_write_picture(text, text, text);
drop function if exists private.image_metadata_ok(jsonb);
drop function if exists private.is_image_file_name(text);
