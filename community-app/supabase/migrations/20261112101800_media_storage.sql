-- Phase 2, milestone 4: media (plan, sections 2e and 2f).
--
-- Storage buckets (Supabase Storage) and who may upload, read, replace and delete in each:
--   incoming     private  A member's upload waits here for a moment. Members upload only into their own
--                         folder and only where the 2f rules let them change the picture; the
--                         optimise-image Edge Function then takes it from here.
--   post-images  private  Pictures on posts. Read through time-limited signed links, by the author and by
--                         whoever can see a post that shows them. Written only by the Edge Function.
--   portfolio    private  Portfolio stills and headshots. Read through signed links by whoever may see the
--                         member's full profile. Written only by the Edge Function.
--   pictures     public   Banners and pictures for profiles, Spaces, events, projects, hero slides and the
--                         site's own banners, kept by size ({kind}/{owner}/{slot}/{width}/{file}). Not
--                         private content, so they have plain public addresses. Written only by the Edge
--                         Function; deleted by whoever may change that picture (2f).
--   originals    private  The untouched original of every upload. Only the Super Admin can read or delete.
--
-- Every bucket takes images only (JPEG, PNG, WebP, GIF, AVIF) up to 10 MB. Nobody uploads audio, and
-- video files go only to Cloudflare Stream, only from the Super Admin (public.stream_videos below).
-- Because only the Edge Function writes the buckets people read from, a modified app can't skip the
-- server-side optimisation (WebP and AVIF, metadata removed, turned upright, size caps).
--
-- Posts: a post's pictures must be the author's own uploads (no outside addresses), and the files a post
-- shows are listed in public.post_files, which the read rule for post-images uses.
-- Video links: public.video_link_site() answers from the same list of player sites as the app
-- (src/core/richtext/embeds.ts), so the app can check a link with the server before posting.
--
-- Undo: supabase/rollbacks/20261112101800_media_storage.down.sql

-- Buckets ------------------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
select b.id, b.id, b.public, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
from (values ('incoming', false), ('post-images', false), ('portfolio', false), ('pictures', true), ('originals', false)) as b (id, public)
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Names and limits -----------------------------------------------------------------------------------

-- A file name the Edge Function and the app make: a random id and an image extension.
create function private.is_image_file_name(file text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(file ~ '^[A-Za-z0-9_-]{8,64}\.(jpg|jpeg|png|webp|gif|avif|JPG|JPEG|PNG|WEBP|GIF|AVIF)$', false)
$$;

-- What the storage server reports about a file, when it reports it: images only, 10 MB at most. The
-- bucket settings above hold the same line inside the storage server itself.
create function private.image_metadata_ok(metadata jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select metadata is null or jsonb_typeof(metadata) <> 'object' or (
    (metadata->>'size' is null or (metadata->>'size' ~ '^[0-9]{1,12}$' and (metadata->>'size')::bigint <= 10485760))
    and (metadata->>'mimetype' is null or metadata->>'mimetype' in ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'))
  )
$$;

-- Who may change a banner or picture (plan 2f, 2k): members their own profile; an event's creator, its
-- Space's moderators and community moderators for events; a Space's moderators and community moderators
-- for Spaces; moderators for projects; whoever may edit a hero for its slides; the Super Admin for
-- everything, and alone for the site's own banners.
create function private.can_write_picture(kind text, owner text, slot text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  is_uuid boolean := coalesce(owner ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
begin
  if auth.uid() is null or slot is null or slot not in ('banner', 'avatar') then return false; end if;
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.deleted_at is not null) then return false; end if;
  case kind
    when 'profile' then return is_uuid and exists (select 1 from public.profiles p where p.id = owner::uuid and p.deleted_at is null)
      and private.can_edit_hero_owner(null, null, owner::uuid, null);
    when 'space' then return is_uuid and exists (select 1 from public.spaces s where s.id = owner::uuid)
      and private.can_edit_hero_owner(owner::uuid, null, null, null);
    when 'event' then return is_uuid and exists (select 1 from public.events e where e.id = owner::uuid)
      and private.can_edit_hero_owner(null, owner::uuid, null, null);
    when 'project' then return is_uuid and exists (select 1 from public.projects x where x.id = owner::uuid) and private.can_moderate();
    when 'hero' then return is_uuid and exists (select 1 from public.hero_sliders h where h.id = owner::uuid) and private.can_edit_hero(owner::uuid);
    when 'site' then return owner in ('home_banner', 'home_lab_card', 'lab_banner') and private.is_super_admin();
    else return false;
  end case;
end $$;

-- An upload into the incoming bucket, by its name:
--   {me}/post/{file}                                  a picture for a post of mine
--   {me}/portfolio/{file}                             a portfolio still or headshot of mine
--   {me}/poster/{file}                                a still for a video (Super Admin only, as only they post video)
--   {me}/picture/{kind}/{owner}/{banner|avatar}/{file} a banner or picture I may change
create function private.can_upload_media(name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(coalesce(name, ''), '/');
  n int := cardinality(string_to_array(coalesce(name, ''), '/'));
begin
  if auth.uid() is null or n < 3 or parts[1] <> auth.uid()::text or not private.is_image_file_name(parts[n]) then return false; end if;
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.deleted_at is not null) then return false; end if;
  return case parts[2]
    when 'post' then n = 3
    when 'portfolio' then n = 3
    when 'poster' then n = 3 and private.is_super_admin()
    when 'picture' then n = 6 and private.can_write_picture(parts[3], parts[4], parts[5])
    else false end;
end $$;

-- For the Edge Function, which checks with the caller's own sign-in before it does anything.
create function public.can_upload_media(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_upload_media(path)
$$;

-- Posts and their pictures ---------------------------------------------------------------------------

-- Which uploaded files each post shows. Kept by the trigger below; read only by the rules.
create table public.post_files (
  post_id uuid not null references public.posts (id) on delete cascade,
  path text not null check (char_length(path) between 3 and 300),
  primary key (post_id, path)
);
create index post_files_path on public.post_files (path);
comment on table public.post_files is 'Files in the post-images bucket that each post shows. Decides who may get a signed link to them.';

-- The post-images paths a post's media refers to, with the AVIF copy of each WebP.
create function private.post_media_paths(media jsonb) returns text[]
language sql immutable set search_path = '' as $$
  with raw as (
    select media->>'path' as p where jsonb_typeof(media) = 'object' and coalesce(media->>'kind', '') <> 'video'
    union all
    select item->>'path' from jsonb_array_elements(case when jsonb_typeof(media->'items') = 'array' then media->'items' else '[]'::jsonb end) item
  )
  select coalesce(array_agg(distinct x), '{}') from (
    select p as x from raw where p is not null
    union all
    select regexp_replace(p, '\.webp$', '.avif') from raw where p ~ '\.webp$'
  ) all_paths
$$;

-- Everything wrong with a post's media, in the app's words. Pictures must be the author's own uploads
-- (author/file in post-images); outside addresses aren't allowed, so nothing on a post loads from another
-- site. Video is the Super Admin's only (the insert rule already says so) and comes from storage or Stream.
create function private.post_media_problems(media jsonb, author uuid) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  problems text[] := '{}';
  own text := '^' || author::text || '/[A-Za-z0-9_-]{8,64}\.(webp|gif|avif)$';
  item jsonb;
  k text;
begin
  if media is null or media = 'null'::jsonb then return problems; end if;
  if jsonb_typeof(media) <> 'object' then return array['That attachment can’t be used.']; end if;
  if media ?| array['src', 'url', 'posterSrc', 'captionsSrc', 'href'] then
    problems := problems || 'Pictures must be uploaded here. Share video and audio as a link in the words of your post.'::text;
  end if;
  case media->>'kind'
    when 'images' then
      if jsonb_typeof(media->'items') <> 'array' or jsonb_array_length(media->'items') not between 1 and 4 then
        problems := problems || 'A post can have 1 to 4 images.'::text;
      else
        for item in select * from jsonb_array_elements(media->'items') loop
          if jsonb_typeof(item) = 'object' and item ?| array['src', 'url'] then
            problems := problems || 'Pictures must be uploaded here. Share video and audio as a link in the words of your post.'::text;
            exit;
          end if;
          if jsonb_typeof(item) <> 'object' or coalesce(item->>'path', '') !~ own then
            problems := problems || 'Each picture must be one you uploaded.'::text;
            exit;
          end if;
          if char_length(coalesce(item->>'alt', '')) > 500 then problems := problems || 'Picture descriptions can be up to 500 characters.'::text; exit; end if;
        end loop;
      end if;
    when 'project' then
      if media ? 'path' and coalesce(media->>'path', '') !~ own then problems := problems || 'The project cover must be a picture you uploaded.'::text; end if;
      if char_length(coalesce(media->>'projectTitle', '')) > 100 or char_length(coalesce(media->>'stage', '')) > 40 then
        problems := problems || 'That project title or stage is too long.'::text;
      end if;
    when 'image' then
      if media ? 'path' then problems := problems || 'Use an images attachment for uploaded pictures.'::text; end if;
    when 'video' then
      if media ? 'streamUid' and coalesce(media->>'streamUid', '') !~ '^[a-f0-9]{32}$' then
        problems := problems || 'That video can’t be used.'::text;
      end if;
    else
      problems := problems || 'That attachment can’t be used.'::text;
  end case;
  -- Only the fields the app writes.
  for k in select jsonb_object_keys(media) loop
    if k not in ('kind', 'items', 'still', 'path', 'projectTitle', 'stage', 'durationSec', 'captions', 'alt', 'streamUid', 'posterPath', 'captionsPath') then
      problems := problems || 'That attachment can’t be used.'::text;
      exit;
    end if;
  end loop;
  return problems;
end $$;

create function private.check_post_media() returns trigger
language plpgsql set search_path = '' as $$
begin
  if private.from_app_user() then
    perform private.raise_problems(private.post_media_problems(new.media, new.author_id));
  end if;
  return new;
end $$;
create trigger check_post_media before insert on public.posts for each row execute function private.check_post_media();

create function private.sync_post_files() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.media is not distinct from old.media then return null; end if;
  delete from public.post_files where post_id = new.id;
  insert into public.post_files (post_id, path)
    select new.id, p from unnest(private.post_media_paths(new.media)) p where p is not null
    on conflict do nothing;
  return null;
end $$;
create trigger sync_post_files after insert or update of media on public.posts for each row execute function private.sync_post_files();

-- Reading a picture on a post, which is what lets someone get a signed link to it: the author, and
-- whoever can see a post that shows it (hidden posts: only those who can moderate them).
create function private.can_read_post_file(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and split_part(name, '/', 1) = auth.uid()::text
    or exists (select 1 from public.post_files f where f.path = name and private.can_see_post(f.post_id))
$$;

-- A portfolio still: whoever may see the member's full profile.
create function private.can_read_portfolio_file(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (auth.uid() is not null and split_part(name, '/', 1) = auth.uid()::text) or private.sees_full_profile(split_part(name, '/', 1)::uuid)
    else false end
$$;

-- Deleting a post picture: its author while no post shows it, and the Super Admin.
create function private.can_delete_post_file(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (auth.uid() is not null and split_part(name, '/', 1) = auth.uid()::text
          and not exists (select 1 from public.post_files f where f.path = name))
    or private.is_super_admin()
$$;

-- Deleting a banner or picture file: whoever may change that picture ({kind}/{owner}/{slot}/{width}/{file}).
create function private.can_delete_picture_file(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select cardinality(string_to_array(name, '/')) = 5
    and private.is_image_file_name(split_part(name, '/', 5))
    and private.can_write_picture(split_part(name, '/', 1), split_part(name, '/', 2), split_part(name, '/', 3))
$$;

-- Storage rules ----------------------------------------------------------------------------------------
-- Nothing here lets the app's users write post-images, portfolio, pictures or originals: only the Edge
-- Function (with the service role) does, after its own checks. Replacing a picture is a new upload
-- through incoming, then deleting the old file.

create policy "media: upload your own images into incoming" on storage.objects for insert to authenticated
  with check (bucket_id = 'incoming' and private.can_upload_media(name) and private.image_metadata_ok(metadata));
create policy "media: see your own uploads in incoming" on storage.objects for select to authenticated
  using (bucket_id = 'incoming' and split_part(name, '/', 1) = auth.uid()::text);
create policy "media: cancel your own uploads in incoming" on storage.objects for delete to authenticated
  using (bucket_id = 'incoming' and split_part(name, '/', 1) = auth.uid()::text);

create policy "media: post pictures for the author and the post's readers" on storage.objects for select to anon, authenticated
  using (bucket_id = 'post-images' and private.can_read_post_file(name));
-- A picture already on a post stays until the post goes; the author can delete one that's on no post.
create policy "media: delete your own unused post pictures" on storage.objects for delete to authenticated
  using (bucket_id = 'post-images' and private.can_delete_post_file(name));

create policy "media: portfolio stills for whoever sees the full profile" on storage.objects for select to anon, authenticated
  using (bucket_id = 'portfolio' and private.can_read_portfolio_file(name));
create policy "media: delete your own portfolio stills" on storage.objects for delete to authenticated
  using (bucket_id = 'portfolio' and (split_part(name, '/', 1) = auth.uid()::text or private.can_moderate()));

create policy "media: banners and pictures are public" on storage.objects for select to anon, authenticated
  using (bucket_id = 'pictures');
create policy "media: delete a banner or picture you may change" on storage.objects for delete to authenticated
  using (bucket_id = 'pictures' and private.can_delete_picture_file(name));

create policy "media: originals for the Super Admin only" on storage.objects for select to authenticated
  using (bucket_id = 'originals' and private.is_super_admin());
create policy "media: the Super Admin deletes originals" on storage.objects for delete to authenticated
  using (bucket_id = 'originals' and private.is_super_admin());

-- Super Admin video through Cloudflare Stream -------------------------------------------------------
-- Not connected yet: Stream is switched on later, with Joey's account. The table is ready so the rules
-- and tests hold now. Rows are added by the stream-video Edge Function, which checks first and then
-- writes with the caller's own sign-in, so these rules apply to it too.

create table public.stream_videos (
  uid text primary key check (uid ~ '^[a-f0-9]{32}$'),
  title text not null check (char_length(title) between 1 and 120),
  status text not null default 'pending_upload' check (status in ('pending_upload', 'processing', 'ready', 'error')),
  -- Lab and paid-tier videos play only with a signed token (plan, section 2).
  requires_signed_urls boolean not null default true,
  duration_seconds numeric check (duration_seconds is null or duration_seconds >= 0),
  thumbnail_seconds numeric not null default 0 check (thumbnail_seconds >= 0),
  -- Caption files on Stream: [{ "language": "en", "label": "English" }].
  captions jsonb not null default '[]' check (jsonb_typeof(captions) = 'array' and jsonb_array_length(captions) <= 20),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.stream_videos is 'Super Admin videos on Cloudflare Stream (not connected yet). Members share video as links.';

create function private.guard_stream_video() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.uid <> old.uid or new.created_at <> old.created_at or new.created_by is distinct from old.created_by then
      raise exception 'That can''t be changed.';
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger guard_stream_video before update on public.stream_videos for each row execute function private.guard_stream_video();

create function private.audit_stream_video() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return null; end if;
  if tg_op = 'INSERT' then perform private.write_audit('content', 'Uploaded the video ' || new.title, 'Cloudflare Stream');
  elsif tg_op = 'DELETE' then perform private.write_audit('content', 'Deleted the video ' || old.title, 'Cloudflare Stream');
  elsif new.title <> old.title or new.captions is distinct from old.captions or new.thumbnail_seconds <> old.thumbnail_seconds then
    perform private.write_audit('content', 'Changed the video ' || new.title);
  end if;
  return null;
end $$;
create trigger audit_stream_video after insert or update or delete on public.stream_videos for each row execute function private.audit_stream_video();

-- A video plays for the Super Admin, and for whoever can see a post or a hero slide that shows it.
create function private.can_play_video(video text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin()
    or exists (select 1 from public.posts p where p.media->>'streamUid' = video and private.can_see_post(p.id))
    or exists (select 1 from public.hero_slides s where s.upload_path = 'stream:' || video and private.can_see_hero(s.slider_id))
$$;

create function public.can_play_video(video text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_play_video(video)
$$;

-- Asked by the stream-video Edge Function before it asks Stream for an upload address.
create function public.can_upload_video() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin()
$$;

alter table public.stream_videos enable row level security;
alter table public.post_files enable row level security;
create policy "videos for the Super Admin and where they're shown" on public.stream_videos for select
  using (private.can_play_video(uid));
create policy "only the Super Admin adds videos" on public.stream_videos for insert
  with check (private.is_super_admin() and created_by = auth.uid());
create policy "only the Super Admin changes videos" on public.stream_videos for update
  using (private.is_super_admin()) with check (private.is_super_admin());
create policy "only the Super Admin deletes videos" on public.stream_videos for delete
  using (private.is_super_admin());
-- post_files has no rules for the app's users: only the functions above read it.

revoke all on public.stream_videos, public.post_files from anon, authenticated;
grant select, insert, update, delete on public.stream_videos to authenticated;
grant all on public.stream_videos, public.post_files to service_role;

-- Video and audio links ------------------------------------------------------------------------------

-- The player site a member's link is from, or null when it isn't on the allowed list. Same list and
-- rules as the app (src/core/richtext/embeds.ts): YouTube, Vimeo, SoundCloud, Spotify, Bandcamp, or a
-- direct https link to an audio or video file.
create function public.video_link_site(url text) returns text
language sql immutable set search_path = '' as $$
  select private.player_site(btrim(url))
$$;

-- Grants ------------------------------------------------------------------------------------------------

grant execute on function private.is_image_file_name(text), private.image_metadata_ok(jsonb), private.can_write_picture(text, text, text),
  private.can_upload_media(text), private.post_media_paths(jsonb), private.post_media_problems(jsonb, uuid),
  private.can_read_post_file(text), private.can_delete_post_file(text), private.can_read_portfolio_file(text), private.can_delete_picture_file(text),
  private.can_play_video(text) to anon, authenticated, service_role;
revoke execute on function public.can_upload_media(text), public.can_play_video(text), public.can_upload_video(),
  public.video_link_site(text) from public, anon;
grant execute on function public.can_upload_media(text), public.can_upload_video() to authenticated, service_role;
grant execute on function public.can_play_video(text), public.video_link_site(text) to anon, authenticated, service_role;
