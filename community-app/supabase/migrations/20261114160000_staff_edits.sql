-- Staff edits and profile links (Joey, 2026-11-14): community moderators and the Super Admin may change members'
-- profiles and the words on casting calls, jobs and films, and every such edit to someone else's work is logged.
-- Members can add website, portfolio, IMDb and social media links to their profile, and the portfolio's words
-- (credits, filmography, skills, samples, reel links) are now kept on the server.
--
--   * A member's profile (name, handle, pronouns, location, bio, open to collaborate, links, roles, reels): the member, the
--     Super Admin, and community moderators (except the Super Admin's own profile). AI guides are edited in Admin,
--     Guides; a deleted member's profile stays as it was. Staff edits are logged with what changed, old and new.
--   * Sign-in email and password are not in the profile. Only the Super Admin changes them, through the
--     manage-sign-in server function, which checks with check_sign_in_change() and logs with note_sign_in_change().
--     Nobody sees or chooses a member's password; no email goes to the old address (Joey, 2026-11-14).
--   * Casting calls and jobs: their poster, community moderators and the Super Admin. Films (Rough Cuts, Insight
--     films and the Screening room): their filmmaker, moderators and the Super Admin, through update_film().
--   * Events, Projects, Challenges, Space About text, posts and comments already allowed moderators; unchanged.
--   * Rough Cuts Insight viewer notes stay private: moderators and the Super Admin read them only through
--     moderate_insight_notes(), which logs every look (unchanged).
-- Undo: supabase/rollbacks/20261114160000_staff_edits.down.sql

-- 1. Who may edit a profile, and the log line for a staff edit -------------------------------------------------

alter table public.audit_log drop constraint audit_log_target_kind_check;
alter table public.audit_log add constraint audit_log_target_kind_check
  check (target_kind in ('space', 'event', 'project', 'post', 'comment', 'member', 'support', 'bug_report', 'film', 'casting_call', 'job'));

create function private.can_edit_profile(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    target = auth.uid()
    or exists (select 1 from public.profiles p where p.id = target and p.deleted_at is null and not p.is_ai
      and (private.is_super_admin() or (private.can_moderate() and p.platform_role <> 'super_admin'))))
$$;

-- The keys of x whose values differ in y (for old and new values in the log).
create function private.jsonb_changed(x jsonb, y jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, x->k), '{}'::jsonb) from jsonb_object_keys(x) k where x->k is distinct from y->k
$$;

-- Only the fields that changed, old and new; updated_at is left out.
create function private.log_staff_edit(kind text, target uuid, summary text, before_row jsonb, after_row jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare b jsonb := '{}'; a jsonb := '{}'; k text;
begin
  for k in select jsonb_object_keys(after_row) loop
    continue when k = 'updated_at';
    if before_row->k is distinct from after_row->k then
      b := b || jsonb_build_object(k, before_row->k);
      a := a || jsonb_build_object(k, after_row->k);
    end if;
  end loop;
  if a = '{}'::jsonb then return; end if;
  perform private.write_audit_about('content', summary, kind, target::text, b, a,
    'Changed the ' || (select string_agg(replace(x, '_', ' '), ', ') from jsonb_object_keys(a) x));
end $$;

-- Reels: the member, moderators and the Super Admin (uploading a reel file stays Super Admin only, in guard_reel).
drop policy "own reels, or anyone's for the super-admin" on public.profile_reels;
create policy "own reels, or a member's for moderators and the super-admin" on public.profile_reels for all
  using (private.can_edit_profile(profile_id)) with check (private.can_edit_profile(profile_id));

-- Runs as the database owner so it can write the log; server jobs (no signed-in member) aren't logged here.
create function private.audit_staff_reel() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.profile_reels := coalesce(new, old);
begin
  if auth.uid() is null or r.profile_id = auth.uid() then return null; end if;
  perform private.write_audit_about('member',
    case tg_op when 'INSERT' then 'Added a reel to ' when 'DELETE' then 'Removed a reel from ' else 'Changed a reel on ' end
      || private.display_name_of(r.profile_id) || '''s profile', 'member', r.profile_id::text,
    case when tg_op = 'INSERT' then null else jsonb_build_object('title', old.title, 'video', old.video_url) end,
    case when tg_op = 'DELETE' then null else jsonb_build_object('title', new.title, 'video', new.video_url) end, r.title);
  return null;
end $$;
create trigger audit_staff_reel after insert or update or delete on public.profile_reels
  for each row execute function private.audit_staff_reel();

-- Profile links (Joey, 2026-11-14): a member's website, portfolio, IMDb and social media, up to 8. Each is a full
-- https address; the social and IMDb kinds must point at that site. They show with the rest of the profile, to
-- whoever may see the full profile (profile_page). The app's src/core/profile/links.ts has the same rules.
alter table public.profiles add column links jsonb not null default '[]'::jsonb
  check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 8);

create function private.clean_links(links jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(links) is distinct from 'array' then links else coalesce((
    select jsonb_agg(jsonb_build_object('kind', e->>'kind', 'url', btrim(coalesce(e->>'url', ''))) order by i)
    from jsonb_array_elements(links) with ordinality x(e, i)
    where jsonb_typeof(e) = 'object' and btrim(coalesce(e->>'url', '')) <> ''), '[]'::jsonb) end
$$;

create function private.links_problems(links jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  problems text[] := '{}'; l jsonb; kind text; url text; host text; label text;
  labels constant jsonb := '{"website": "Website", "portfolio": "Portfolio", "imdb": "IMDb", "instagram": "Instagram", "tiktok": "TikTok",
    "youtube": "YouTube", "vimeo": "Vimeo", "x": "X (Twitter)", "facebook": "Facebook", "linkedin": "LinkedIn", "letterboxd": "Letterboxd",
    "threads": "Threads", "bluesky": "Bluesky"}';
  sites constant jsonb := '{"imdb": ["imdb.com"], "instagram": ["instagram.com"], "tiktok": ["tiktok.com"], "youtube": ["youtube.com", "youtu.be"],
    "vimeo": ["vimeo.com"], "x": ["x.com", "twitter.com"], "facebook": ["facebook.com", "fb.com"], "linkedin": ["linkedin.com"],
    "letterboxd": ["letterboxd.com"], "threads": ["threads.net", "threads.com"], "bluesky": ["bsky.app"]}';
begin
  if jsonb_typeof(links) is distinct from 'array' then return array['Links need to be a list.']; end if;
  if jsonb_array_length(links) > 8 then problems := problems || 'Add up to 8 links.'::text; end if;
  for l in select e from jsonb_array_elements(links) x(e) loop
    kind := case when jsonb_typeof(l) = 'object' then l->>'kind' end;
    if kind is null or not labels ? kind then problems := problems || 'Choose what each link is.'::text; continue; end if;
    label := labels->>kind;
    url := btrim(coalesce(l->>'url', ''));
    if char_length(url) > 300 then problems := problems || ('Keep the ' || label || ' link under 300 characters.'); continue; end if;
    host := lower(substring(url from '^https://([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)(?::[0-9]+)?(?:[/?#]\S*)?$'));
    if host is null then problems := problems || ('Use a full address starting with https:// for ' || label || '.'); continue; end if;
    if sites ? kind and not exists (select 1 from jsonb_array_elements_text(sites->kind) s(site) where host = site or host like '%.' || site) then
      problems := problems || ('The ' || label || ' link needs to be on ' || (sites->kind->>0) || '.');
    end if;
  end loop;
  return coalesce((select array_agg(p order by first) from (select p, min(i) first from unnest(problems) with ordinality u(p, i) group by p) d), '{}');
end $$;

-- The portfolio's words (Joey, 2026-11-14): credits, filmography, skills, samples and reel links, kept by section as
-- { "section-id": [ { "id": "...", "values": { "field": "text" } } ] }, so they reach the server (and can be imported
-- from TMDB, then edited by staff). Picture and file uploads stay in their own tables. Saving a section replaces that
-- section; sections not sent are kept, so a section whose role was dropped comes back if the role is added again.
alter table public.profiles add column portfolio jsonb not null default '{}'::jsonb check (jsonb_typeof(portfolio) = 'object');

create function private.portfolio_problems(p jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare problems text[] := '{}'; k text; v jsonb; e jsonb; f record;
begin
  if jsonb_typeof(p) is distinct from 'object' then return array['The portfolio can''t be read. Try again.']; end if;
  if octet_length(p::text) > 200000 then return array['The portfolio is too long. Remove some entries.']; end if;
  for k, v in select x.key, x.value from jsonb_each(p) x loop
    if k !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(k) > 40 or jsonb_typeof(v) is distinct from 'array' then
      problems := problems || 'The portfolio can''t be read. Try again.'::text; continue;
    end if;
    if jsonb_array_length(v) > 30 then problems := problems || 'A portfolio section holds up to 30 entries.'::text; end if;
    for e in select y from jsonb_array_elements(v) y loop
      if jsonb_typeof(e) is distinct from 'object' or jsonb_typeof(e->'id') is distinct from 'string' or char_length(e->>'id') not between 1 and 80
         or jsonb_typeof(e->'values') is distinct from 'object' then
        problems := problems || 'The portfolio can''t be read. Try again.'::text; continue;
      end if;
      for f in select z.key, z.value from jsonb_each(e->'values') z loop
        if jsonb_typeof(f.value) is distinct from 'string' or char_length(f.key) > 40 then problems := problems || 'The portfolio can''t be read. Try again.'::text;
        elsif char_length(f.value #>> '{}') > 2000 then problems := problems || 'Keep each portfolio field under 2,000 characters.'::text;
        end if;
      end loop;
    end loop;
  end loop;
  return coalesce((select array_agg(x order by first) from (select x, min(i) first from unnest(problems) with ordinality u(x, i) group by x) d), '{}');
end $$;

-- Each entry as { id, values } only (anything else the browser sent is dropped). Call after portfolio_problems().
create function private.clean_portfolio(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(s.key, (select coalesce(jsonb_agg(jsonb_build_object('id', e->'id', 'values', e->'values') order by i), '[]'::jsonb)
    from jsonb_array_elements(s.value) with ordinality x(e, i))), '{}'::jsonb)
  from jsonb_each(p) s
$$;

-- 2. Profiles: the same rules in the profile functions (from their latest versions) -------------------------------

CREATE OR REPLACE FUNCTION public.save_profile(profile jsonb, member uuid DEFAULT NULL::uuid)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  me uuid := auth.uid();
  target uuid := coalesce(member, auth.uid());
  old public.profiles;
  old_roles jsonb;
  keep text[];
  next_handle text;
  next_links jsonb;
  next_portfolio jsonb;
  before_json jsonb;
  after_json jsonb;
  problems text[];
  changed text[] := '{}';
  result public.profiles;
begin
  if me is null then raise exception 'Sign in to edit your profile.'; end if;
  if jsonb_typeof(profile) is distinct from 'object' then raise exception 'Nothing to save.'; end if;
  if not private.can_edit_profile(target) then raise exception 'You can only edit your own profile.'; end if;
  select * into old from public.profiles p where p.id = target for update;
  if old.id is null or old.deleted_at is not null then raise exception 'Profile not found.'; end if;
  keep := array(select pr.role_id from public.profile_roles pr where pr.profile_id = target);
  old_roles := coalesce((select jsonb_agg(jsonb_build_array(pr.role_id, pr.rank, pr.display_label) order by pr.rank) from public.profile_roles pr where pr.profile_id = target), '[]');
  next_handle := regexp_replace(btrim(coalesce(profile->>'handle', old.handle::text)), '^@', '');

  next_portfolio := case when profile ? 'portfolio' then old.portfolio || coalesce(profile->'portfolio', '{}'::jsonb) else old.portfolio end;
  next_links := case when profile ? 'links' then private.clean_links(profile->'links') else old.links end;
  problems := private.links_problems(next_links) || private.portfolio_problems(next_portfolio) || private.basics_problems(profile) || private.bio_problems(profile->>'bio') || private.role_selection_problems(profile->'roles', keep);
  if jsonb_typeof(profile->'openToCollaborate') is distinct from 'boolean' then problems := problems || 'Say whether you''re open to collaborate.'::text; end if;
  if next_handle <> old.handle::text then problems := problems || private.handle_change_problems(target, next_handle); end if;
  perform private.raise_problems(problems);

  if next_handle <> old.handle::text then perform private.apply_handle_change(target, old.handle::text, next_handle); end if;
  update public.profiles set
    display_name = btrim(profile->>'displayName'),
    pronouns = nullif(btrim(coalesce(profile->>'pronouns', '')), ''),
    location = btrim(profile->>'location'),
    bio = btrim(coalesce(profile->>'bio', '')),
    open_to_collaborate = (profile->>'openToCollaborate')::boolean,
    links = next_links,
    portfolio = private.clean_portfolio(next_portfolio)
    where id = target returning * into result;
  perform private.replace_roles(target, profile->'roles');

  -- A moderator or the Super Admin editing someone else's profile is logged with what changed (Joey, 2026-11-14).
  if target <> me then
    if result.display_name <> old.display_name then changed := changed || 'name'::text; end if;
    if result.handle <> old.handle then changed := changed || 'handle'::text; end if;
    if result.pronouns is distinct from old.pronouns then changed := changed || 'pronouns'::text; end if;
    if result.location <> old.location then changed := changed || 'location'::text; end if;
    if result.bio <> old.bio then changed := changed || 'bio'::text; end if;
    if result.open_to_collaborate <> old.open_to_collaborate then changed := changed || 'open to collaborate'::text; end if;
    if result.links <> old.links then changed := changed || 'links'::text; end if;
    if result.portfolio <> old.portfolio then changed := changed || 'portfolio'::text; end if;
    if old_roles <> coalesce((select jsonb_agg(jsonb_build_array(pr.role_id, pr.rank, pr.display_label) order by pr.rank) from public.profile_roles pr where pr.profile_id = target), '[]') then
      changed := changed || 'roles'::text;
    end if;
    if cardinality(changed) > 0 then
      before_json := jsonb_build_object('displayName', old.display_name, 'handle', old.handle, 'pronouns', old.pronouns, 'location', old.location, 'bio', old.bio, 'openToCollaborate', old.open_to_collaborate, 'links', old.links, 'portfolio', old.portfolio, 'roles', old_roles);
      after_json := jsonb_build_object('displayName', result.display_name, 'handle', result.handle, 'pronouns', result.pronouns, 'location', result.location, 'bio', result.bio, 'openToCollaborate', result.open_to_collaborate, 'links', result.links, 'portfolio', result.portfolio,
        'roles', coalesce((select jsonb_agg(jsonb_build_array(pr.role_id, pr.rank, pr.display_label) order by pr.rank) from public.profile_roles pr where pr.profile_id = target), '[]'));
      perform private.write_audit_about('member', 'Edited ' || old.display_name || '''s profile', 'member', target::text,
        private.jsonb_changed(before_json, after_json), private.jsonb_changed(after_json, before_json), 'Changed the ' || array_to_string(changed, ', '));
    end if;
  end if;
  return result;
end $$;

CREATE OR REPLACE FUNCTION public.change_handle(new_handle text, member uuid DEFAULT NULL::uuid)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  me uuid := auth.uid();
  target uuid := coalesce(member, auth.uid());
  old public.profiles;
  next text := regexp_replace(btrim(coalesce(new_handle, '')), '^@', '');
  problems text[];
  result public.profiles;
begin
  if me is null then raise exception 'Sign in to change your handle.'; end if;
  if not private.can_edit_profile(target) then raise exception 'You can only change your own handle.'; end if;
  select * into old from public.profiles p where p.id = target for update;
  if old.id is null or old.deleted_at is not null then raise exception 'Profile not found.'; end if;
  if next = old.handle::text then raise exception 'That is already your handle.'; end if;
  problems := private.handle_change_problems(target, next);
  if cardinality(problems) > 0 then raise exception '%', array_to_string(problems, E'\n'); end if;
  perform private.apply_handle_change(target, old.handle::text, next);
  select * into result from public.profiles p where p.id = target;
  return result;
end $$;

CREATE OR REPLACE FUNCTION private.handle_change_problems(target uuid, next text)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  problems text[] := '{}';
  changed timestamptz := (select p.handle_changed_at from public.profiles p where p.id = target);
begin
  if char_length(next) < 3 then problems := problems || 'Handles need at least 3 characters.'::text;
  elsif char_length(next) > 30 then problems := problems || 'Keep your handle under 30 characters.'::text;
  elsif next !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then problems := problems || 'Use lowercase letters, numbers and single hyphens.'::text;
  elsif private.is_reserved_handle(next) then problems := problems || 'That handle is reserved. Try another.'::text;
  end if;
  if not private.is_super_admin() and target = auth.uid() and changed is not null and changed + interval '30 days' > now() then
    problems := problems || ('You can change your handle again on ' || to_char(changed + interval '30 days', 'FMMonth FMDD, YYYY') || '.');
  end if;
  if private.handle_taken(next, target) then problems := problems || 'That handle is taken.'::text; end if;
  return problems;
end $$;

CREATE OR REPLACE FUNCTION private.guard_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $$
declare problems text[] := '{}';
begin
  if not private.from_app_user() then return new; end if;
  if old.deleted_at is not null then raise exception 'This account was deleted.'; end if;
  if new.id <> old.id or new.created_at <> old.created_at or new.deleted_at is distinct from old.deleted_at
     or new.handle_changed_at is distinct from old.handle_changed_at then
    raise exception 'That can''t be changed.';
  end if;
  if new.is_ai <> old.is_ai then raise exception 'Only the server marks an account as AI.'; end if;
  if new.platform_role <> old.platform_role or new.tier <> old.tier then
    if not private.is_super_admin() then raise exception 'Only the super-admin can change roles and tiers.'; end if;
    if 'super_admin' in (new.platform_role, old.platform_role) then raise exception 'The super-admin role can''t be given or taken here.'; end if;
  end if;
  if old.id <> auth.uid() and not private.is_super_admin() then
    -- Moderators may change other members' pictures (and whether the picture shows over the banner), and nothing else.
    if (to_jsonb(new) - 'avatar' - 'banner' - 'show_avatar') <> (to_jsonb(old) - 'avatar' - 'banner' - 'show_avatar') then
      raise exception 'Moderators can change a member''s pictures only.';
    end if;
  end if;
  if new.handle <> old.handle then raise exception 'Change a handle from Settings, where the handle rules apply.'; end if;
  if new.onboarding_done <> old.onboarding_done or new.onboarding_skipped <> old.onboarding_skipped
     or new.onboarding_finished_at is distinct from old.onboarding_finished_at then
    raise exception 'Setup progress is saved by the setup steps.';
  end if;
  if new.display_name <> old.display_name and char_length(btrim(new.display_name)) not between 2 and 60 then
    problems := problems || 'Add your name (at least 2 characters, at most 60).'::text;
  end if;
  if new.location <> old.location and char_length(btrim(new.location)) not between 2 and 60 then
    problems := problems || 'Add a city or region (at most 60 characters).'::text;
  end if;
  if new.pronouns is distinct from old.pronouns and char_length(coalesce(new.pronouns, '')) > 30 then
    problems := problems || 'Keep your pronouns under 30 characters.'::text;
  end if;
  if new.bio <> old.bio then problems := problems || private.bio_problems(new.bio); end if;
  if new.links <> old.links then problems := problems || private.links_problems(new.links); end if;
  if new.portfolio <> old.portfolio then problems := problems || private.portfolio_problems(new.portfolio); end if;
  perform private.raise_problems(problems);
  if new.avatar is distinct from old.avatar then perform private.raise_problems(array_remove(array[private.picture_problem(new.avatar)], null)); end if;
  if new.banner is distinct from old.banner then perform private.raise_problems(array_remove(array[private.picture_problem(new.banner)], null)); end if;
  return new;
end $$;

CREATE OR REPLACE FUNCTION public.profile_page(h text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  current_handle text := public.resolve_handle(h);
  p public.profiles;
  roles jsonb;
  card jsonb;
  full_view boolean;
begin
  if current_handle is null then return null; end if;
  select * into p from public.profiles x where x.handle operator(extensions.=) current_handle::extensions.citext and x.deleted_at is null and x.trashed_at is null;
  if p.id is null then return null; end if;
  full_view := private.sees_full_profile(p.id);
  roles := coalesce((select jsonb_agg(jsonb_build_object('role_id', pr.role_id, 'rank', pr.rank, 'display_label', pr.display_label) order by pr.rank)
    from public.profile_roles pr where pr.profile_id = p.id), '[]');
  card := jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar,
    'platform_role', p.platform_role, 'profile_roles', roles);
  return jsonb_build_object(
    'full', full_view,
    'membersOnly', not private.profile_is_public(p.id),
    'profile', case when full_view then card || jsonb_build_object(
        'pronouns', p.pronouns, 'location', p.location, 'bio', p.bio, 'banner', p.banner, 'show_avatar', p.show_avatar,
        'open_to_collaborate', p.open_to_collaborate, 'links', p.links, 'portfolio', p.portfolio, 'handle_changed_at', p.handle_changed_at, 'created_at', p.created_at)
      else card end);
end $$;

-- 3. Casting calls and jobs -------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_casting_call(call uuid, d jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare me uuid := auth.uid(); project uuid := private.try_uuid(d->>'projectId'); c public.casting_calls; n public.casting_calls; id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  perform private.raise_problems(private.posting_problems('casting', d));
  if call is null then
    if not private.meets_tier('filmmaker') then raise exception 'Posting casting calls starts at the Filmmaker tier.'; end if;
    if project is not null and not private.owns_project(project) then raise exception 'You can only add casting calls to your own projects.'; end if;
    insert into public.casting_calls (project_id, title, role_name, description, paid, pay, shoot_dates, location, remote, apply_by)
    values (project, btrim(d->>'title'), btrim(d->>'roleName'), btrim(d->>'description'), coalesce((d->>'paid')::boolean, false),
      left(btrim(coalesce(d->>'pay', '')), 120), left(btrim(coalesce(d->>'shootDates', '')), 120), left(btrim(coalesce(d->>'location', '')), 100),
      coalesce((d->>'remote')::boolean, false), (d->>'applyBy')::date)
    returning casting_calls.id into id;
    return id;
  end if;
  select * into c from public.casting_calls x where x.id = call;
  if c.id is null or (c.created_by is distinct from me and not private.can_moderate()) then raise exception 'That casting call isn''t yours to edit.'; end if;
  update public.casting_calls set title = btrim(d->>'title'), role_name = btrim(d->>'roleName'), description = btrim(d->>'description'),
    paid = coalesce((d->>'paid')::boolean, false), pay = left(btrim(coalesce(d->>'pay', '')), 120), shoot_dates = left(btrim(coalesce(d->>'shootDates', '')), 120),
    location = left(btrim(coalesce(d->>'location', '')), 100), remote = coalesce((d->>'remote')::boolean, false), apply_by = (d->>'applyBy')::date,
    status = case when d->>'status' in ('open', 'closed') then d->>'status' else status end, updated_at = now()
  where casting_calls.id = call returning * into n;
  -- A moderator's or the Super Admin's edit to someone else's casting call is logged (Joey, 2026-11-14).
  if c.created_by is distinct from me then perform private.log_staff_edit('casting_call', call, 'Edited the casting call ' || c.title, to_jsonb(c), to_jsonb(n)); end if;
  return call;
end $$;

CREATE OR REPLACE FUNCTION public.save_job(job uuid, d jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare me uuid := auth.uid(); j public.jobs; n public.jobs; id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  perform private.raise_problems(private.posting_problems('job', d));
  if job is null then
    if not private.meets_tier('filmmaker') then raise exception 'Posting on the Job board starts at the Filmmaker tier.'; end if;
    insert into public.jobs (title, kind, department, rate, dates, location, remote, description, apply_by)
    values (btrim(d->>'title'), d->>'kind', left(btrim(coalesce(d->>'department', '')), 60), btrim(d->>'rate'), left(btrim(coalesce(d->>'dates', '')), 120),
      left(btrim(coalesce(d->>'location', '')), 100), coalesce((d->>'remote')::boolean, false), btrim(d->>'description'), (d->>'applyBy')::date)
    returning jobs.id into id;
    return id;
  end if;
  select * into j from public.jobs x where x.id = job;
  if j.id is null or (j.created_by is distinct from me and not private.can_moderate()) then raise exception 'That job isn''t yours to edit.'; end if;
  update public.jobs set title = btrim(d->>'title'), kind = d->>'kind', department = left(btrim(coalesce(d->>'department', '')), 60), rate = btrim(d->>'rate'),
    dates = left(btrim(coalesce(d->>'dates', '')), 120), location = left(btrim(coalesce(d->>'location', '')), 100), remote = coalesce((d->>'remote')::boolean, false),
    description = btrim(d->>'description'), apply_by = (d->>'applyBy')::date,
    status = case when d->>'status' in ('open', 'filled', 'closed') then d->>'status' else status end, updated_at = now()
  where jobs.id = job returning * into n;
  if j.created_by is distinct from me then perform private.log_staff_edit('job', job, 'Edited the job ' || j.title, to_jsonb(j), to_jsonb(n)); end if;
  return job;
end $$;


-- 3b. Importing credits from TMDB (Joey, 2026-11-14) ------------------------------------------------------------------

-- A member's IMDb link finds their film and TV credits through The Movie Database (TMDB), never IMDb itself; the
-- tmdb-credits server function does the lookup with the TMDB key saved in Admin, API keys, and the member ticks
-- which credits to add before anything is saved. TMDB's free API is for non-commercial use: Joey plans no paid tiers
-- for a year; its commercial terms need a look before paid tiers turn on.
alter table public.api_keys drop constraint api_keys_service_check;
alter table public.api_keys add constraint api_keys_service_check check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend', 'tmdb', 'custom'));
alter table public.integration_checks drop constraint integration_checks_service_check;
alter table public.integration_checks add constraint integration_checks_service_check check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend', 'tmdb'));

-- Whether the import button shows: a TMDB key is saved in Admin, API keys. Says nothing about the key itself.
create function public.credit_import_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.api_keys k where k.name = 'TMDB_API_KEY')
$$;

CREATE OR REPLACE FUNCTION private.api_key_rule(key_name text)
 RETURNS TABLE(service text, pattern text, problem text)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $$
  select r.service, r.pattern, r.problem from (values
    ('ANTHROPIC_API_KEY', 'anthropic', '^sk-ant-[A-Za-z0-9_-]{20,250}$', 'A Claude API key starts with sk-ant-.'),
    ('CLOUDFLARE_ACCOUNT_ID', 'cloudflare_stream', '^[a-f0-9]{32}$', 'The Cloudflare account ID is 32 letters and digits (a to f, 0 to 9).'),
    ('CLOUDFLARE_STREAM_API_TOKEN', 'cloudflare_stream', '^[A-Za-z0-9_-]{30,200}$', 'Paste the Stream API token as Cloudflare shows it.'),
    ('CLOUDFLARE_STREAM_KEY_ID', 'cloudflare_stream', '^[a-f0-9]{32}$', 'The signing key ID is 32 letters and digits (a to f, 0 to 9).'),
    ('CLOUDFLARE_STREAM_KEY_JWK', 'cloudflare_stream', '^[A-Za-z0-9+/=]{100,}$', 'Paste the signing key''s "jwk" value (a long base64 text).'),
    ('CLOUDFLARE_STREAM_CUSTOMER_CODE', 'cloudflare_stream', '^[a-z0-9]{6,64}$', 'The customer code is the part after customer- in Stream''s playback addresses.'),
    ('AGORA_APP_ID', 'agora', '^[0-9a-fA-F]{32}$', 'The Agora App ID is 32 letters and digits.'),
    ('AGORA_APP_CERTIFICATE', 'agora', '^[0-9a-fA-F]{32}$', 'The Agora App Certificate is 32 letters and digits.'),
    ('ZOOM_VIDEO_SDK_KEY', 'zoom', '^[A-Za-z0-9_-]{16,64}$', 'The Zoom Video SDK key is 16 to 64 letters and digits, from the Video SDK app.'),
    ('ZOOM_VIDEO_SDK_SECRET', 'zoom', '^[A-Za-z0-9_-]{24,128}$', 'The Zoom Video SDK secret is 24 to 128 letters and digits, from the Video SDK app.'),
    ('ZOOM_MEETING_SDK_KEY', 'zoom', '^[A-Za-z0-9_-]{16,64}$', 'The Zoom Meeting SDK client ID is 16 to 64 letters and digits, from the Meeting SDK app.'),
    ('ZOOM_MEETING_SDK_SECRET', 'zoom', '^[A-Za-z0-9_-]{24,128}$', 'The Zoom Meeting SDK client secret is 24 to 128 letters and digits, from the Meeting SDK app.'),
    ('OPENAI_API_KEY', 'openai', '^sk-[A-Za-z0-9_-]{20,250}$', 'An OpenAI API key starts with sk-.'),
    ('GEMINI_API_KEY', 'gemini', '^AIza[0-9A-Za-z_-]{35}$', 'A Gemini API key starts with AIza and is 39 characters long.'),
    ('RESEND_API_KEY', 'resend', '^re_[A-Za-z0-9_]{10,200}$', 'A Resend API key starts with re_.'),
    ('EMAIL_FROM', 'resend', '^([^<>@]{1,80} <)?[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}>?$', 'Write the sender like Indie Film Lab <lab@theindiefilmcollective.org>.'),
    ('TMDB_API_KEY', 'tmdb', '^([a-f0-9]{32}|eyJ[A-Za-z0-9._-]{100,})$', 'Paste the TMDB API key (32 letters and digits) or the API read access token (it starts with eyJ).'),
    ('EMAIL_REPLY_TO', 'resend', '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$', 'The reply-to is one email address.')
  ) as r (name, service, pattern, problem)
  where r.name = key_name
$$;

-- 4. Films: the words on a film --------------------------------------------------------------------------------

-- Title, logline, runtime, credits and the notes wanted, plus an Insight film's genre, format, stage, director and
-- statement. The video changes through versions. The filmmaker, moderators and the Super Admin; a staff edit is logged.
create function public.update_film(film uuid, d jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); f public.films; n public.films; problems text[] := '{}';
  t int := char_length(btrim(coalesce(d->>'title', ''))); l int := char_length(btrim(coalesce(d->>'logline', '')));
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if jsonb_typeof(d) is distinct from 'object' then raise exception 'Nothing to save.'; end if;
  select * into f from public.films x where x.id = film and x.status <> 'withdrawn' for update;
  if f.id is null then raise exception 'That film isn''t here.'; end if;
  if f.owner_id is distinct from me and not private.can_moderate() then raise exception 'Only the filmmaker, moderators and the Super Admin can edit this film.'; end if;
  if t < 2 or t > 100 then problems := problems || 'Give the film a title (2 to 100 characters).'::text; end if;
  if l < 10 or l > 300 then problems := problems || 'Write a logline of 10 to 300 characters.'::text; end if;
  if d->>'runtimeMinutes' is not null and ((d->>'runtimeMinutes') !~ '^\d{1,3}$' or (d->>'runtimeMinutes')::int not between 1 and 300) then
    problems := problems || 'Runtime is 1 to 300 minutes.'::text;
  end if;
  if char_length(btrim(coalesce(d->>'credits', ''))) > 1500 then problems := problems || 'Credits are up to 1,500 characters.'::text; end if;
  if char_length(btrim(coalesce(d->>'feedbackWanted', ''))) > 500 then problems := problems || 'What you want feedback on is up to 500 characters.'::text; end if;
  if char_length(btrim(coalesce(d->>'genre', ''))) > 40 then problems := problems || 'Genre is up to 40 characters.'::text; end if;
  if char_length(btrim(coalesce(d->>'format', ''))) > 40 then problems := problems || 'Format is up to 40 characters.'::text; end if;
  if char_length(btrim(coalesce(d->>'stage', ''))) > 40 then problems := problems || 'Stage is up to 40 characters.'::text; end if;
  if char_length(btrim(coalesce(d->>'director', ''))) > 100 then problems := problems || 'Director is up to 100 characters.'::text; end if;
  if char_length(btrim(coalesce(d->>'statement', ''))) > 1500 then problems := problems || 'The filmmaker''s statement is up to 1,500 characters.'::text; end if;
  perform private.raise_problems(problems);
  update public.films set
    title = btrim(d->>'title'), logline = btrim(d->>'logline'), runtime_minutes = (d->>'runtimeMinutes')::int,
    credits = btrim(coalesce(d->>'credits', '')),
    feedback_wanted = case when f.insight then f.feedback_wanted else btrim(coalesce(d->>'feedbackWanted', '')) end,
    genre = case when f.insight and d ? 'genre' then btrim(d->>'genre') else genre end,
    film_format = case when f.insight and d ? 'format' then btrim(d->>'format') else film_format end,
    stage = case when f.insight and d ? 'stage' then btrim(d->>'stage') else stage end,
    director = case when f.insight and d ? 'director' then btrim(d->>'director') else director end,
    statement = case when f.insight and d ? 'statement' then btrim(d->>'statement') else statement end
  where films.id = film returning * into n;
  if f.owner_id is distinct from me then
    perform private.log_staff_edit('film', film, 'Edited the film ' || f.title,
      to_jsonb(f) - 'video_url' - 'status' - 'listed_at' - 'reviewed_by' - 'review_note', to_jsonb(n) - 'video_url' - 'status' - 'listed_at' - 'reviewed_by' - 'review_note');
  end if;
end $$;

-- 5. Sign-in: the Super Admin only, through the manage-sign-in server function ----------------------------------

-- The server function asks this, as the Super Admin, before it changes anything in Supabase Auth.
create function public.check_sign_in_change(member uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can change a member''s sign-in.'; end if;
  if member = auth.uid() then raise exception 'Change your own sign-in in Settings.'; end if;
  if not exists (select 1 from public.profiles p where p.id = member and p.deleted_at is null and not p.is_ai) then
    raise exception 'Profile not found.';
  end if;
end $$;

-- And this once the change is made: the Audit log line, never a password or a link.
create function public.note_sign_in_change(member uuid, kind text, old_email text default null, new_email text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  perform public.check_sign_in_change(member);
  who := private.display_name_of(member);
  if kind = 'email' then
    perform private.write_audit_about('member', 'Changed ' || who || '''s sign-in email', 'member', member::text,
      jsonb_build_object('email', lower(btrim(old_email))), jsonb_build_object('email', lower(btrim(new_email))), 'No email was sent to the old address.');
  elsif kind = 'reset_link' then
    perform private.write_audit_about('member', 'Sent ' || who || ' a password reset link', 'member', member::text, null, null,
      'The link went to their sign-in email. Nobody else sees it.');
  else
    raise exception 'Unknown sign-in change.';
  end if;
end $$;

-- 6. Who may run what -------------------------------------------------------------------------------------------

grant execute on function private.can_edit_profile(uuid) to anon, authenticated, service_role;
revoke execute on function private.log_staff_edit(text, uuid, text, jsonb, jsonb), private.audit_staff_reel(), private.jsonb_changed(jsonb, jsonb) from public, anon, authenticated;
grant execute on function private.clean_links(jsonb), private.links_problems(jsonb), private.clean_portfolio(jsonb), private.portfolio_problems(jsonb) to authenticated, service_role;
revoke execute on function public.credit_import_on() from public, anon;
grant execute on function public.credit_import_on() to authenticated;
revoke execute on function public.update_film(uuid, jsonb), public.check_sign_in_change(uuid), public.note_sign_in_change(uuid, text, text, text) from public, anon;
grant execute on function public.update_film(uuid, jsonb), public.check_sign_in_change(uuid), public.note_sign_in_change(uuid, text, text, text) to authenticated;
