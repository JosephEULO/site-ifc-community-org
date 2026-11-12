-- Phase 2: the hero slider (Joey, 2026-11-12), our own replacement for the Slider Revolution plugin.
--   - Each hero (a Space, an event, a profile, or one of the site's two banners) can have up to 8
--     slides: a picture or a video, with an optional headline, text and button.
--   - Video is a YouTube or Vimeo link; only Super Admins add an uploaded file.
--   - Who changes slides is who changes that banner today: Super Admins everywhere; community
--     moderators on Spaces, events and profiles; a Space's moderators on their Space; an event's
--     creator (and its Space's moderators) on their event; members on their own profile. The Home
--     and Indie Film Lab page banners stay Super Admin only.
--   - Slider Revolution Anywhere: a hero can show a module instead of its slides. Only Super Admins
--     switch it on or change it (it loads someone else's script). Only the key is stored.
--   - Every change goes in the audit log.
-- Undo: supabase/rollbacks/20261112100700_hero_slider.down.sql

-- One row per hero: how its slides move, and the Slider Revolution option. --------------------------

create table public.hero_sliders (
  id uuid primary key default gen_random_uuid(),
  space_id uuid unique references public.spaces (id) on delete cascade,
  event_id uuid unique references public.events (id) on delete cascade,
  profile_id uuid unique references public.profiles (id) on delete cascade,
  -- The site's own banners (the Lab card on Home is a card, not a hero).
  site_slot text unique references public.site_images (slot) on delete cascade check (site_slot in ('home_banner', 'lab_banner')),
  transition text not null default 'fade' check (transition in ('fade', 'slide')),
  ken_burns boolean not null default false,
  autoplay boolean not null default true,
  interval_seconds smallint not null default 7 check (interval_seconds between 3 and 20),
  -- Slide words start hidden: most heroes already carry the page's own title.
  show_text boolean not null default false,
  mode text not null default 'native' check (mode in ('native', 'slider_revolution')),
  -- Only the key from a Slider Revolution Anywhere embed line; the app builds the script address from a fixed host.
  slider_revolution_key text check (slider_revolution_key ~ '^[A-Za-z0-9_-]{4,64}$'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint one_owner check (num_nonnulls(space_id, event_id, profile_id, site_slot) = 1),
  constraint slider_revolution_needs_a_key check (mode = 'native' or slider_revolution_key is not null)
);
comment on table public.hero_sliders is 'Hero slider settings, one per hero (Joey, 2026-11-12). A hero with no slides shows its banner picture on its own.';

create table public.hero_slides (
  id uuid primary key default gen_random_uuid(),
  slider_id uuid not null references public.hero_sliders (id) on delete cascade,
  position smallint not null check (position between 1 and 8),
  kind text not null check (kind in ('picture', 'video')),
  -- The picture and its framing ({ "path": "...", "focusX": 50, "focusY": 50, "zoom": 1 }), or a video's still.
  picture jsonb check (picture is null or jsonb_typeof(picture) = 'object'),
  video_url text check (video_url is null or private.is_reel_link(video_url)),
  -- An uploaded file in storage. Only Super Admins add one.
  upload_path text check (upload_path is null or char_length(upload_path) between 1 and 300),
  headline text check (char_length(headline) between 1 and 80),
  body text check (char_length(body) between 1 and 200),
  button_label text check (char_length(button_label) between 1 and 30),
  -- A page inside the app ("/events") or an https address.
  button_href text check (char_length(button_href) <= 300 and (
    button_href ~ '^/[A-Za-z0-9._~/?=&#%+-]*$' and button_href !~ '^//'
    or button_href ~ '^https://[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(:[0-9]+)?(/[^[:space:]\\]*)?$'
  )),
  shade smallint not null default 35 check (shade between 0 and 80),
  created_at timestamptz not null default now(),
  constraint one_slide_per_position unique (slider_id, position) deferrable initially immediate,
  constraint a_button_needs_both check ((button_label is null) = (button_href is null)),
  constraint picture_or_video check (
    (kind = 'picture' and picture is not null and video_url is null and upload_path is null)
    or (kind = 'video' and (video_url is null) <> (upload_path is null))
  )
);
create index hero_slides_by_slider on public.hero_slides (slider_id, position);

-- Who may change a hero ---------------------------------------------------------------------------

create function private.can_edit_hero(slider uuid) returns boolean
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
      else false end
    from public.hero_sliders h where h.id = slider), false)
$$;

-- The same question before the row exists (creating a hero's settings row).
create function private.can_edit_hero_owner(space uuid, event uuid, profile uuid, site text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then false
    when private.is_super_admin() then true
    when site is not null then false
    when space is not null then private.can_moderate() or private.is_space_moderator(space)
    when event is not null then private.can_moderate() or exists (
      select 1 from public.events e where e.id = event
        and (e.created_by = auth.uid() or (e.space_id is not null and private.is_space_moderator(e.space_id))))
    when profile is not null then private.can_moderate() or profile = auth.uid()
    else false end
$$;

-- Banners are public wherever their owner can be seen. (By owner, so a row just inserted can be
-- returned: a lookup by id wouldn't see it yet.)
create function private.can_see_hero_owner(space uuid, event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when space is not null then private.can_see_space(space)
    when event is not null then exists (select 1 from public.events e where e.id = event and (e.space_id is null or private.can_see_space(e.space_id)))
    else true end
$$;

create function private.can_see_hero(slider uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_hero_owner(h.space_id, h.event_id) from public.hero_sliders h where h.id = slider), false)
$$;

-- What a hero is called in the log: "the banner of Crew Call", "the Home page banner".
create function private.hero_label(slider uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when h.space_id is not null then 'the banner of ' || (select s.name from public.spaces s where s.id = h.space_id)
      when h.event_id is not null then 'the banner of ' || (select e.title from public.events e where e.id = h.event_id)
      when h.profile_id is not null then 'the banner of ' || private.display_name_of(h.profile_id)
      when h.site_slot = 'home_banner' then 'the Home page banner'
      else 'the Indie Film Lab page banner' end
    from public.hero_sliders h where h.id = slider), 'a banner')
$$;

create function private.hero_area(slider uuid) returns public.audit_area
language sql stable security definer set search_path = '' as $$
  select case
    when h.space_id is not null then 'space'::public.audit_area
    when h.event_id is not null then 'event'::public.audit_area
    when h.profile_id is not null then 'member'::public.audit_area
    else 'site'::public.audit_area end
  from public.hero_sliders h where h.id = slider
$$;

-- Guards ------------------------------------------------------------------------------------------

create function private.guard_hero_slider() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if tg_op = 'UPDATE' and (new.id <> old.id
     or new.space_id is distinct from old.space_id or new.event_id is distinct from old.event_id
     or new.profile_id is distinct from old.profile_id or new.site_slot is distinct from old.site_slot) then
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
create trigger guard_hero_slider before insert or update on public.hero_sliders for each row execute function private.guard_hero_slider();

create function private.guard_hero_slide() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if tg_op = 'UPDATE' and new.slider_id <> old.slider_id then raise exception 'That can''t be changed.'; end if;
  if new.upload_path is not null and (tg_op = 'INSERT' or new.upload_path is distinct from old.upload_path)
     and not private.is_super_admin() then
    raise exception 'Only Super Admins can upload a video file. Link a YouTube or Vimeo video instead.';
  end if;
  return new;
end $$;
create trigger guard_hero_slide before insert or update on public.hero_slides for each row execute function private.guard_hero_slide();

-- Reordering: one call swaps a slide with its neighbour and logs it once. The position column
-- can't be updated directly through the API (see the grants below).
create function public.move_hero_slide(slide uuid, direction text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.hero_slides;
  other public.hero_slides;
begin
  if direction not in ('up', 'down') then raise exception 'Move a slide up or down.'; end if;
  select * into me from public.hero_slides where id = slide;
  if not found or not private.can_see_hero(me.slider_id) then raise exception 'That slide wasn''t found.'; end if;
  if not private.can_edit_hero(me.slider_id) then raise exception 'You can''t change this banner.'; end if;
  if direction = 'up' then
    select * into other from public.hero_slides where slider_id = me.slider_id and position < me.position order by position desc limit 1;
  else
    select * into other from public.hero_slides where slider_id = me.slider_id and position > me.position order by position limit 1;
  end if;
  if not found then return; end if;
  set constraints public.one_slide_per_position deferred;
  update public.hero_slides set position = other.position where id = me.id;
  update public.hero_slides set position = me.position where id = other.id;
  perform private.write_audit(private.hero_area(me.slider_id), 'Moved a slide ' || direction || ' on ' || private.hero_label(me.slider_id),
    'Slide ' || me.position || ' → ' || other.position);
end $$;

-- Audit log ---------------------------------------------------------------------------------------

create function private.audit_hero_slider() returns trigger
language plpgsql set search_path = '' as $$
declare
  changes text[] := '{}';
  label text := private.hero_label(new.id);
  area public.audit_area := private.hero_area(new.id);
begin
  if not private.from_app_user() then return null; end if;
  if tg_op = 'INSERT' then
    if new.mode = 'slider_revolution' then perform private.write_audit(area, 'Switched ' || label || ' to Slider Revolution', 'New embed key'); end if;
    return null;
  end if;
  if new.transition <> old.transition then changes := changes || ('Transition: ' || old.transition || ' → ' || new.transition); end if;
  if new.ken_burns <> old.ken_burns then changes := changes || ('Slow zoom ' || case when new.ken_burns then 'on' else 'off' end); end if;
  if new.autoplay <> old.autoplay then changes := changes || ('Plays on its own: ' || case when new.autoplay then 'on' else 'off' end); end if;
  if new.interval_seconds <> old.interval_seconds then changes := changes || ('Each slide: ' || old.interval_seconds || 's → ' || new.interval_seconds || 's'); end if;
  if new.show_text <> old.show_text then changes := changes || ('Slide words ' || case when new.show_text then 'shown' else 'hidden' end); end if;
  if cardinality(changes) > 0 then perform private.write_audit(area, 'Changed the slide settings of ' || label, array_to_string(changes, '. ')); end if;
  if new.mode <> old.mode then
    perform private.write_audit(area, case when new.mode = 'slider_revolution' then 'Switched ' || label || ' to Slider Revolution'
      else 'Switched ' || label || ' back to the built-in slider' end,
      case when new.slider_revolution_key is distinct from old.slider_revolution_key then 'New embed key' end);
  elsif new.slider_revolution_key is distinct from old.slider_revolution_key then
    perform private.write_audit(area, 'Changed the Slider Revolution module on ' || label,
      case when new.slider_revolution_key is null then 'Embed key removed' else 'New embed key' end);
  end if;
  return null;
end $$;
create trigger audit_hero_slider after insert or update on public.hero_sliders for each row execute function private.audit_hero_slider();

create function private.audit_hero_slide() returns trigger
language plpgsql set search_path = '' as $$
declare
  slider uuid := case when tg_op = 'DELETE' then old.slider_id else new.slider_id end;
begin
  if not private.from_app_user() then return null; end if;
  -- A slide going with its whole hero (a Space or event deleted) isn't logged slide by slide.
  if not exists (select 1 from public.hero_sliders where id = slider) then return null; end if;
  if tg_op = 'INSERT' then
    perform private.write_audit(private.hero_area(new.slider_id), 'Added a slide to ' || private.hero_label(new.slider_id),
      case when new.kind = 'video' then 'A video slide' else 'A picture slide' end);
  elsif tg_op = 'DELETE' then
    perform private.write_audit(private.hero_area(old.slider_id), 'Removed a slide from ' || private.hero_label(old.slider_id), 'Slide ' || old.position);
  elsif (to_jsonb(new) - 'position') <> (to_jsonb(old) - 'position') then
    perform private.write_audit(private.hero_area(new.slider_id), 'Changed a slide on ' || private.hero_label(new.slider_id), 'Slide ' || new.position);
  end if;
  return null;
end $$;
create trigger audit_hero_slide after insert or update or delete on public.hero_slides for each row execute function private.audit_hero_slide();

-- Row-level security --------------------------------------------------------------------------------

alter table public.hero_sliders enable row level security;
alter table public.hero_slides enable row level security;

create policy "heroes are public where their owner is" on public.hero_sliders for select using (private.can_see_hero_owner(space_id, event_id));
create policy "who can change the banner sets up its slider" on public.hero_sliders for insert
  with check (private.can_edit_hero_owner(space_id, event_id, profile_id, site_slot));
create policy "who can change the banner changes its slider" on public.hero_sliders for update
  using (private.can_edit_hero(id)) with check (private.can_edit_hero(id));

create policy "slides are public where their hero is" on public.hero_slides for select using (private.can_see_hero(slider_id));
create policy "who can change the banner adds slides" on public.hero_slides for insert with check (private.can_edit_hero(slider_id));
create policy "who can change the banner edits slides" on public.hero_slides for update
  using (private.can_edit_hero(slider_id)) with check (private.can_edit_hero(slider_id));
create policy "who can change the banner removes slides" on public.hero_slides for delete using (private.can_edit_hero(slider_id));

-- API access (row-level security above decides row by row) -----------------------------------------

-- Supabase gives new tables to the API roles by default, so start these from nothing too.
revoke all on public.hero_sliders, public.hero_slides from anon, authenticated;
grant select on public.hero_sliders, public.hero_slides to anon, authenticated;
grant insert (space_id, event_id, profile_id, site_slot, transition, ken_burns, autoplay, interval_seconds, show_text, mode, slider_revolution_key)
  on public.hero_sliders to authenticated;
grant update (transition, ken_burns, autoplay, interval_seconds, show_text, mode, slider_revolution_key) on public.hero_sliders to authenticated;
grant insert (slider_id, position, kind, picture, video_url, upload_path, headline, body, button_label, button_href, shade)
  on public.hero_slides to authenticated;
-- No position here: reordering goes through move_hero_slide, which logs it once.
grant update (kind, picture, video_url, upload_path, headline, body, button_label, button_href, shade) on public.hero_slides to authenticated;
grant delete on public.hero_slides to authenticated;
revoke execute on function public.move_hero_slide(uuid, text) from public, anon;
grant execute on function public.move_hero_slide(uuid, text) to authenticated;
