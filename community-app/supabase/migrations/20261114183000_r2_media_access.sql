-- Media on Cloudflare R2 (Joey, 2026-11-14: move heavy storage to Cloudflare, one module at a time).
-- When the app's media switch is set to r2, files live in R2 and the media Worker hands out links to them. The
-- Worker can't use the storage rules on storage.objects (R2 has no such table), so it asks the database the
-- same questions those rules ask, with the caller's own sign-in: this function. Uploading keeps using
-- public.can_upload_media. Nothing here changes who may see what.
create function public.can_read_media(bucket text, path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(case bucket
    when 'pictures' then true
    when 'post-images' then private.can_read_post_file(path)
    when 'portfolio' then private.can_read_portfolio_file(path)
    when 'originals' then private.is_super_admin()
    when 'resources' then auth.uid() is not null
      and exists (select 1 from public.resource_versions v where v.file_path = path and private.can_read_resource(v.resource_id))
    else false
  end, false)
$$;
comment on function public.can_read_media(text, text) is 'For the media Worker (Cloudflare R2): may the caller get a link to this file? The same rules as the storage buckets.';

revoke execute on function public.can_read_media(text, text) from public;
grant execute on function public.can_read_media(text, text) to anon, authenticated, service_role;
