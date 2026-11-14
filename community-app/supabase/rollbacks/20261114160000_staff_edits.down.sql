-- Undo 20261114160000_staff_edits: only the member and the Super Admin edit a profile, posters and the Super Admin edit
-- casting calls and jobs, and films have no edit function. Audit log lines already written stay (casting call and job
-- lines lose their link to the post).
drop function if exists public.note_sign_in_change(uuid, text, text, text);
drop function if exists public.check_sign_in_change(uuid);
drop function if exists public.update_film(uuid, jsonb);
drop trigger if exists audit_staff_reel on public.profile_reels;
drop function if exists private.audit_staff_reel();
drop policy if exists "own reels, or a member's for moderators and the super-admin" on public.profile_reels;
create policy "own reels, or anyone's for the super-admin" on public.profile_reels for all
  using ((profile_id = auth.uid()) or private.is_super_admin()) with check ((profile_id = auth.uid()) or private.is_super_admin());
drop function if exists public.credit_import_on();
delete from public.integration_checks where service = 'tmdb';
delete from public.api_keys where service = 'tmdb';
alter table public.api_keys drop constraint api_keys_service_check;
alter table public.api_keys add constraint api_keys_service_check check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend', 'custom'));
alter table public.integration_checks drop constraint integration_checks_service_check;
alter table public.integration_checks add constraint integration_checks_service_check check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend'));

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
  problems text[];
  changed text[] := '{}';
  result public.profiles;
begin
  if me is null then raise exception 'Sign in to edit your profile.'; end if;
  if jsonb_typeof(profile) is distinct from 'object' then raise exception 'Nothing to save.'; end if;
  if target <> me and not private.is_super_admin() then raise exception 'You can only edit your own profile.'; end if;
  select * into old from public.profiles p where p.id = target for update;
  if old.id is null or old.deleted_at is not null then raise exception 'Profile not found.'; end if;
  keep := array(select pr.role_id from public.profile_roles pr where pr.profile_id = target);
  old_roles := coalesce((select jsonb_agg(jsonb_build_array(pr.role_id, pr.rank, pr.display_label) order by pr.rank) from public.profile_roles pr where pr.profile_id = target), '[]');
  next_handle := regexp_replace(btrim(coalesce(profile->>'handle', old.handle::text)), '^@', '');

  problems := private.basics_problems(profile) || private.bio_problems(profile->>'bio') || private.role_selection_problems(profile->'roles', keep);
  if jsonb_typeof(profile->'openToCollaborate') is distinct from 'boolean' then problems := problems || 'Say whether you''re open to collaborate.'::text; end if;
  if next_handle <> old.handle::text then problems := problems || private.handle_change_problems(target, next_handle); end if;
  perform private.raise_problems(problems);

  if next_handle <> old.handle::text then perform private.apply_handle_change(target, old.handle::text, next_handle); end if;
  update public.profiles set
    display_name = btrim(profile->>'displayName'),
    pronouns = nullif(btrim(coalesce(profile->>'pronouns', '')), ''),
    location = btrim(profile->>'location'),
    bio = btrim(coalesce(profile->>'bio', '')),
    open_to_collaborate = (profile->>'openToCollaborate')::boolean
    where id = target returning * into result;
  perform private.replace_roles(target, profile->'roles');

  -- A Super Admin editing someone else's profile is logged with what changed (plan, section 2c).
  if target <> me then
    if result.display_name <> old.display_name then changed := changed || 'name'::text; end if;
    if result.handle <> old.handle then changed := changed || 'handle'::text; end if;
    if result.pronouns is distinct from old.pronouns then changed := changed || 'pronouns'::text; end if;
    if result.location <> old.location then changed := changed || 'location'::text; end if;
    if result.bio <> old.bio then changed := changed || 'bio'::text; end if;
    if result.open_to_collaborate <> old.open_to_collaborate then changed := changed || 'open to collaborate'::text; end if;
    if old_roles <> coalesce((select jsonb_agg(jsonb_build_array(pr.role_id, pr.rank, pr.display_label) order by pr.rank) from public.profile_roles pr where pr.profile_id = target), '[]') then
      changed := changed || 'roles'::text;
    end if;
    if cardinality(changed) > 0 then
      perform private.write_audit('member', 'Edited ' || old.display_name || '''s profile', 'Changed the ' || array_to_string(changed, ', '));
    end if;
  end if;
  return result;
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
        'open_to_collaborate', p.open_to_collaborate, 'handle_changed_at', p.handle_changed_at, 'created_at', p.created_at)
      else card end);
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
  if target <> me and not private.is_super_admin() then raise exception 'You can only change your own handle.'; end if;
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
  if not private.is_super_admin() and changed is not null and changed + interval '30 days' > now() then
    problems := problems || ('You can change your handle again on ' || to_char(changed + interval '30 days', 'FMMonth FMDD, YYYY') || '.');
  end if;
  if private.handle_taken(next, target) then problems := problems || 'That handle is taken.'::text; end if;
  return problems;
end $$;

CREATE OR REPLACE FUNCTION public.save_casting_call(call uuid, d jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare me uuid := auth.uid(); project uuid := private.try_uuid(d->>'projectId'); c public.casting_calls; id uuid;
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
  if c.id is null or (c.created_by is distinct from me and not private.is_super_admin()) then raise exception 'That casting call isn''t yours to edit.'; end if;
  update public.casting_calls set title = btrim(d->>'title'), role_name = btrim(d->>'roleName'), description = btrim(d->>'description'),
    paid = coalesce((d->>'paid')::boolean, false), pay = left(btrim(coalesce(d->>'pay', '')), 120), shoot_dates = left(btrim(coalesce(d->>'shootDates', '')), 120),
    location = left(btrim(coalesce(d->>'location', '')), 100), remote = coalesce((d->>'remote')::boolean, false), apply_by = (d->>'applyBy')::date,
    status = case when d->>'status' in ('open', 'closed') then d->>'status' else status end, updated_at = now()
  where casting_calls.id = call;
  return call;
end $$;

CREATE OR REPLACE FUNCTION public.save_job(job uuid, d jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare me uuid := auth.uid(); j public.jobs; id uuid;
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
  if j.id is null or (j.created_by is distinct from me and not private.is_super_admin()) then raise exception 'That job isn''t yours to edit.'; end if;
  update public.jobs set title = btrim(d->>'title'), kind = d->>'kind', department = left(btrim(coalesce(d->>'department', '')), 60), rate = btrim(d->>'rate'),
    dates = left(btrim(coalesce(d->>'dates', '')), 120), location = left(btrim(coalesce(d->>'location', '')), 100), remote = coalesce((d->>'remote')::boolean, false),
    description = btrim(d->>'description'), apply_by = (d->>'applyBy')::date,
    status = case when d->>'status' in ('open', 'filled', 'closed') then d->>'status' else status end, updated_at = now()
  where jobs.id = job;
  return job;
end $$;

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
    ('EMAIL_REPLY_TO', 'resend', '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$', 'The reply-to is one email address.')
  ) as r (name, service, pattern, problem)
  where r.name = key_name
$$;

drop function if exists private.clean_portfolio(jsonb);
drop function if exists private.portfolio_problems(jsonb);
alter table public.profiles drop column if exists portfolio;
drop function if exists private.links_problems(jsonb);
drop function if exists private.clean_links(jsonb);
alter table public.profiles drop column if exists links;
drop function if exists private.jsonb_changed(jsonb, jsonb);
drop function if exists private.log_staff_edit(text, uuid, text, jsonb, jsonb);
drop function if exists private.can_edit_profile(uuid);
update public.audit_log set target_kind = null, target_id = null where target_kind in ('casting_call', 'job');
alter table public.audit_log drop constraint audit_log_target_kind_check;
alter table public.audit_log add constraint audit_log_target_kind_check
  check (target_kind in ('space', 'event', 'project', 'post', 'comment', 'member', 'support', 'bug_report', 'film'));
