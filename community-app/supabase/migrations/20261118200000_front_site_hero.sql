-- File 71: the front site's header (Joey, Nov 18: "all the features with adding changing the header image and adding
-- sliders or a video or an embedding slider evolution that we have on the community site I want that for the front
-- page"). The same header options the community's banners have, for www.theindiefilmcollective.org, set in Admin,
-- Front site, by the Super Admin:
--   - a header picture with its framing and gradient;
--   - up to 8 slides, each a picture or a video (a YouTube or Vimeo link, or an uploaded file), with optional words and
--     a button, and how the slider moves;
--   - or a Slider Revolution Anywhere module instead (only its key is kept; the script address is rebuilt from the
--     fixed host, never pasted HTML).
-- Kept on the front site's settings row as public.front_site_settings.hero, in the same shape the community's slider
-- uses: { banner, slides, settings }. An empty object (the default) means the front site's own header, unchanged.
-- The front site reads it without signing in; only the Super Admin changes it. The same rules as the community's
-- slides are checked here, and every change goes in the audit log.
-- Also lets the Super Admin upload the header picture (site picture slot 'front_banner').
-- Needs file 70. To undo both, undo 71 before 70 (Code check L2). Undo: supabase/rollbacks/20261118200000_front_site_hero.down.sql

do $$ begin
  if to_regclass('public.front_site_settings') is null then raise exception 'Run file 70 (the front site sections) first.'; end if;
end $$;

alter table public.front_site_settings add column if not exists hero jsonb not null default '{}';
alter table public.front_site_settings drop constraint if exists front_site_hero_is_an_object;
alter table public.front_site_settings add constraint front_site_hero_is_an_object check (jsonb_typeof(hero) = 'object');

-- Visitors read the header with the sections; the Super Admin changes it (row security from file 70 decides who).
grant select (hero) on public.front_site_settings to anon;
grant update (hero) on public.front_site_settings to authenticated;

-- What's wrong with a picture in the header, or null. The same frame as the community's banners: an https address,
-- two gradient stops, a caption, where it sits and how far it's zoomed (and, for the header picture, its gradient).
create or replace function private.front_site_picture_problem(p jsonb, with_shade boolean) returns text
language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if jsonb_typeof(p) <> 'object' then return 'A picture is described by its address and frame.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('src', 'from', 'to', 'angle', 'alt', 'focusX', 'focusY', 'zoom') and not (with_shade and k = 'shade') then
      return 'Unknown picture detail: ' || k;
    end if;
  end loop;
  if p ? 'src' and (jsonb_typeof(p -> 'src') <> 'string' or (p ->> 'src') !~ '^https://[^[:space:]]+$' or char_length(p ->> 'src') > 600) then
    return 'That picture can''t be used.';
  end if;
  if jsonb_typeof(p -> 'from') is distinct from 'string' or (p ->> 'from') !~ '^#[0-9a-fA-F]{6}$'
     or jsonb_typeof(p -> 'to') is distinct from 'string' or (p ->> 'to') !~ '^#[0-9a-fA-F]{6}$' then
    return 'That picture can''t be used.';
  end if;
  if jsonb_typeof(p -> 'alt') is distinct from 'string' or char_length(p ->> 'alt') > 160 then return 'A picture''s caption is up to 160 characters.'; end if;
  if p ? 'angle' and jsonb_typeof(p -> 'angle') <> 'number' then return 'That picture can''t be used.'; end if;
  if (p ? 'focusX' and (jsonb_typeof(p -> 'focusX') <> 'number' or (p ->> 'focusX')::numeric not between 0 and 100))
     or (p ? 'focusY' and (jsonb_typeof(p -> 'focusY') <> 'number' or (p ->> 'focusY')::numeric not between 0 and 100))
     or (p ? 'zoom' and (jsonb_typeof(p -> 'zoom') <> 'number' or (p ->> 'zoom')::numeric not between 1 and 3)) then
    return 'That position can''t be used.';
  end if;
  if p ? 'shade' and (jsonb_typeof(p -> 'shade') <> 'number' or (p ->> 'shade')::numeric not between 0 and 80 or (p ->> 'shade')::numeric % 1 <> 0) then
    return 'The gradient goes from 0 to 80%.';
  end if;
  return null;
end $$;

-- What's wrong with the header, or null. Mirrors the app's rules (src/core/hero) and the community's slide table.
create or replace function private.front_site_hero_problem(h jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  k text;
  s jsonb;
  st jsonb := h -> 'settings';
  b jsonb;
  problem text;
  href text;
  ids text[] := '{}';
begin
  if jsonb_typeof(h) <> 'object' then return 'The header is described by its picture, slides and settings.'; end if;
  for k in select jsonb_object_keys(h) loop
    if k not in ('banner', 'slides', 'settings') then return 'Unknown header detail: ' || k; end if;
  end loop;

  if h ? 'banner' and jsonb_typeof(h -> 'banner') <> 'null' then
    problem := private.front_site_picture_problem(h -> 'banner', true);
    if problem is not null then return problem; end if;
  end if;

  if h ? 'slides' then
    if jsonb_typeof(h -> 'slides') <> 'array' then return 'The slides are a list.'; end if;
    if jsonb_array_length(h -> 'slides') > 8 then return 'A banner can have up to 8 slides.'; end if;
    for s in select value from jsonb_array_elements(h -> 'slides') loop
      if jsonb_typeof(s) <> 'object' then return 'A slide is a picture or a video.'; end if;
      for k in select jsonb_object_keys(s) loop
        if k not in ('id', 'kind', 'picture', 'videoUrl', 'videoFile', 'headline', 'text', 'button', 'shade') then return 'Unknown slide detail: ' || k; end if;
      end loop;
      if jsonb_typeof(s -> 'id') is distinct from 'string' or (s ->> 'id') !~ '^[A-Za-z0-9_-]{1,64}$' then return 'Each slide needs its own id.'; end if;
      if (s ->> 'id') = any (ids) then return 'Each slide needs its own id.'; end if;
      ids := ids || (s ->> 'id');
      if s ? 'picture' then
        problem := private.front_site_picture_problem(s -> 'picture', false);
        if problem is not null then return problem; end if;
      end if;
      if s ? 'videoUrl' and (jsonb_typeof(s -> 'videoUrl') <> 'string' or (
           (s ->> 'videoUrl') !~ '^https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}(&t=[0-9]{1,6})?$'
           and (s ->> 'videoUrl') !~ '^https://vimeo\.com/[0-9]{5,12}(/[0-9a-f]{6,20})?$')) then
        return 'Paste a YouTube or Vimeo link.';
      end if;
      if s ? 'videoFile' and (jsonb_typeof(s -> 'videoFile') <> 'string' or char_length(s ->> 'videoFile') > 600
           or (s ->> 'videoFile') !~* '^https://[^[:space:]]+\.(mp4|webm|mov|m4v)(\?[^[:space:]]*)?$') then
        return 'That video file can''t be used.';
      end if;
      if (s ->> 'kind') = 'picture' then
        if not s ? 'picture' then return 'Choose a picture for the slide.'; end if;
        if s ? 'videoUrl' or s ? 'videoFile' then return 'A picture slide has no video.'; end if;
      elsif (s ->> 'kind') = 'video' then
        if (s ? 'videoUrl') = (s ? 'videoFile') then return 'A video slide has a link or a file, not both.'; end if;
      else
        return 'A slide is a picture or a video.';
      end if;
      if s ? 'headline' and (jsonb_typeof(s -> 'headline') <> 'string' or char_length(s ->> 'headline') not between 1 and 80) then return 'A headline is up to 80 characters.'; end if;
      if s ? 'text' and (jsonb_typeof(s -> 'text') <> 'string' or char_length(s ->> 'text') not between 1 and 200) then return 'Slide text is up to 200 characters.'; end if;
      if s ? 'button' then
        b := s -> 'button';
        if jsonb_typeof(b) <> 'object' or (select count(*) from jsonb_object_keys(b)) <> 2
           or jsonb_typeof(b -> 'label') is distinct from 'string' or char_length(b ->> 'label') not between 1 and 30
           or jsonb_typeof(b -> 'href') is distinct from 'string' then
          return 'A button needs both a label (up to 30 characters) and a link.';
        end if;
        href := b ->> 'href';
        if char_length(href) > 300 or not (
             (href ~ '^/[A-Za-z0-9._~/?=&#%+-]*$' and href !~ '^//')
             or href ~ '^https://[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(:[0-9]+)?(/[^[:space:]\\]*)?$') then
          return 'A button goes to a page on the site ("/events") or an https address.';
        end if;
      end if;
      if s ? 'shade' and (jsonb_typeof(s -> 'shade') <> 'number' or (s ->> 'shade')::numeric not between 0 and 80 or (s ->> 'shade')::numeric % 1 <> 0) then
        return 'The gradient goes from 0 to 80%.';
      end if;
    end loop;
  end if;

  if h ? 'settings' then
    if jsonb_typeof(st) <> 'object' then return 'The slide settings are missing.'; end if;
    for k in select jsonb_object_keys(st) loop
      if k not in ('transition', 'kenBurns', 'autoplay', 'intervalSeconds', 'showText', 'mode', 'sliderRevolutionKey') then return 'Unknown slide setting: ' || k; end if;
    end loop;
    if (st ->> 'transition') is null or (st ->> 'transition') not in ('fade', 'slide') then return 'Pick a fade or a slide.'; end if;
    if jsonb_typeof(st -> 'kenBurns') is distinct from 'boolean' or jsonb_typeof(st -> 'autoplay') is distinct from 'boolean'
       or jsonb_typeof(st -> 'showText') is distinct from 'boolean' then
      return 'Those slide settings can''t be used.';
    end if;
    if jsonb_typeof(st -> 'intervalSeconds') is distinct from 'number' or (st ->> 'intervalSeconds')::numeric % 1 <> 0
       or (st ->> 'intervalSeconds')::numeric not between 3 and 20 then
      return 'Each slide shows for 3 to 20 seconds.';
    end if;
    if (st ->> 'mode') is null or (st ->> 'mode') not in ('native', 'slider_revolution') then return 'Pick the built-in slider or Slider Revolution.'; end if;
    if st ? 'sliderRevolutionKey' and (jsonb_typeof(st -> 'sliderRevolutionKey') <> 'string' or (st ->> 'sliderRevolutionKey') !~ '^[A-Za-z0-9_-]{4,64}$') then
      return 'That Slider Revolution key can''t be used.';
    end if;
    if (st ->> 'mode') = 'slider_revolution' and not st ? 'sliderRevolutionKey' then return 'Paste the Slider Revolution embed line first.'; end if;
  end if;
  -- Anything but the front site's own header ({}) says how its slides move (Code check L1).
  if h <> '{}'::jsonb and not h ? 'settings' then return 'The slide settings are missing.'; end if;
  return null;
end $$;

-- What the header shows, in a few words for the audit log.
create or replace function private.front_site_hero_words(h jsonb) returns text
language sql immutable set search_path = '' as $$
  select case
    when h -> 'settings' ->> 'mode' = 'slider_revolution' then 'a Slider Revolution module'
    when jsonb_array_length(coalesce(h -> 'slides', '[]')) = 1 then '1 slide'
    when jsonb_array_length(coalesce(h -> 'slides', '[]')) > 1 then jsonb_array_length(h -> 'slides') || ' slides'
    when jsonb_typeof(h -> 'banner') = 'object' and h -> 'banner' ? 'src' then 'a header picture'
    else 'the front site''s own header' end
$$;

-- File 70's guard, now also checking the header and logging its changes.
create or replace function private.guard_front_site_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; turned text[] := '{}'; problem text; changes text[] := '{}';
begin
  for k, v in select * from jsonb_each(new.sections) loop
    if k not in ('about', 'how', 'lab', 'events', 'community', 'preview', 'join') then
      raise exception 'Unknown front site section: %', k;
    end if;
    if jsonb_typeof(v) <> 'boolean' then raise exception 'Each front site section is on or off (true or false).'; end if;
  end loop;
  problem := private.front_site_hero_problem(new.hero);
  if problem is not null then raise exception '%', problem; end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  if new.sections is distinct from old.sections then
    select coalesce(array_agg(x.k || case when coalesce((new.sections ->> x.k)::boolean, true) then ' on' else ' off' end order by x.n), '{}')
      into turned
      from unnest(array['about', 'how', 'lab', 'events', 'community', 'preview', 'join']) with ordinality as x(k, n)
      where coalesce((new.sections ->> x.k)::boolean, true) is distinct from coalesce((old.sections ->> x.k)::boolean, true);
    if auth.uid() is not null and cardinality(turned) > 0 then
      perform private.write_audit('site', 'Changed the front site sections', array_to_string(turned, ', '));
    end if;
  end if;
  if new.hero is distinct from old.hero and auth.uid() is not null then
    if (new.hero -> 'banner') is distinct from (old.hero -> 'banner') then changes := changes || 'Header picture changed'::text; end if;
    if (new.hero -> 'slides') is distinct from (old.hero -> 'slides') then changes := changes || 'Slides changed'::text; end if;
    if (new.hero -> 'settings') is distinct from (old.hero -> 'settings') then changes := changes || 'Slide settings changed'::text; end if;
    perform private.write_audit('site', 'Changed the front site header',
      array_to_string(changes, '. ') || '. Shows ' || private.front_site_hero_words(new.hero));
  end if;
  return new;
end $$;
revoke execute on function private.guard_front_site_settings(), private.front_site_hero_problem(jsonb),
  private.front_site_picture_problem(jsonb, boolean), private.front_site_hero_words(jsonb) from public, anon, authenticated;

-- The header picture's upload slot ('front_banner'), for the Super Admin, as the Home and Lab banners have
-- (the same function as supabase/migrations/20261115140000_resource_library_edit.sql, plus that slot).
create or replace function private.can_write_picture(kind text, owner text, slot text) returns boolean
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
    when 'site' then return owner in ('home_banner', 'home_lab_card', 'lab_banner', 'front_banner') and private.is_super_admin();
    when 'resource' then return is_uuid and exists (select 1 from public.resources r where r.id = owner::uuid) and private.can_moderate();
    else return false;
  end case;
end $$;
