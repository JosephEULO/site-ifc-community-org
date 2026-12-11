-- Phase 2, milestone 2 (Accounts and onboarding): the rules the database enforces for accounts.
--   1. Handles: made from first and last name at sign-up, numbered when taken, reserved words
--      blocked, changed at most once every 30 days (Super Admins any time), and an old handle is
--      held for 90 days so nobody else can claim it. Same rules as src/core/profile/handles.ts.
--   2. Profile saves: one function checks the basics, the bio and the roles exactly like the app's
--      forms (src/core/profile/schema.ts and the taxonomy's role rules), and the role rules also
--      hold for direct writes to profile_roles.
--   3. Guided onboarding: which steps are done or skipped, saved step by step, so it can resume.
--   4. Personal settings: one private row per member (theme, notifications, privacy, tagging).
--   5. Account deletion and data export, for yourself only. A Super Admin can't be deleted this
--      way. Lab decisions and the audit log stay readable; the person's own words and pictures go.
-- Nothing here touches tiers, platform roles or Lab membership: none of these functions can grant
-- a tier, a role or Lab access.
-- Undo: supabase/rollbacks/20261112100700_accounts.down.sql

-- New profile columns ---------------------------------------------------------------------------------

alter table public.profiles
  add column onboarding_done text[] not null default '{}'
    check (onboarding_done <@ array['photo', 'cover', 'basics', 'roles', 'bio']),
  add column onboarding_skipped text[] not null default '{}'
    check (onboarding_skipped <@ array['photo', 'cover', 'basics', 'roles', 'bio']),
  add column onboarding_finished_at timestamptz,
  add column deleted_at timestamptz;
comment on column public.profiles.deleted_at is 'Set when the member deleted their account. The row stays, anonymised, so Lab decisions and the audit log still point somewhere.';

-- Accounts that existed before onboarding don't get sent through it.
update public.profiles set onboarding_finished_at = created_at where onboarding_finished_at is null;

-- 1. Handles ------------------------------------------------------------------------------------------

-- RESERVED_HANDLES in src/core/profile/handles.ts. Keep the two lists the same.
create function private.reserved_handles() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'admin', 'administrator', 'support', 'help', 'staff', 'moderator', 'mod', 'superadmin', 'root', 'system',
    'lab', 'thelab', 'indiefilmlab', 'lounge', 'thelounge', 'collective', 'indiefilmcollective', 'ifc', 'official',
    'settings', 'join', 'login', 'signin', 'signup', 'members', 'spaces', 'events', 'projects', 'talent', 'messages',
    'me', 'edit', 'api', 'null', 'undefined', 'joseph-eulo-official'
  ]::text[]
$$;

create function private.is_reserved_handle(h text) returns boolean
language sql immutable set search_path = '' as $$
  select lower(h) = any (private.reserved_handles()) or replace(lower(h), '-', '') = any (private.reserved_handles())
$$;

-- Lowercase letters and numbers from a first and last name, accents removed: "José Eulo" becomes
-- "joseeulo" (handleFromName).
create function private.handle_from_name(first_name text, last_name text) returns text
language sql immutable set search_path = '' as $$
  select left(regexp_replace(lower(regexp_replace(normalize(coalesce(first_name, '') || coalesce(last_name, ''), NFKD), '[̀-ͯ]', '', 'g')), '[^a-z0-9]', '', 'g'), 30)
$$;

-- Old handles, held for 90 days after a change so they keep pointing at their owner and nobody else
-- can claim them (Joey, 2026-11-11). Only database functions read or write this.
create table private.handle_holds (
  handle text primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  held_until timestamptz not null
);
revoke all on private.handle_holds from public, anon, authenticated;

-- Taken by someone else, now or within their 90-day hold.
create function private.handle_taken(h text, except_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.handle operator(extensions.=) h::extensions.citext and p.id is distinct from except_profile)
      or exists (select 1 from private.handle_holds x where x.handle = lower(h) and x.held_until > now() and x.profile_id is distinct from except_profile)
$$;

-- The base handle, or the base with the lowest free number after it (nextFreeHandle).
create function private.next_free_handle(base text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  clean text := coalesce(nullif(base, ''), 'member');
  candidate text;
  n int := 2;
begin
  -- Handles need 3 characters; a very short name is padded rather than refused.
  if char_length(clean) < 3 then clean := rpad(clean, 3, '0'); end if;
  if not private.handle_taken(clean, null) and not private.is_reserved_handle(clean) then return clean; end if;
  loop
    candidate := left(clean, 30 - char_length(n::text)) || n::text;
    if not private.handle_taken(candidate, null) then return candidate; end if;
    n := n + 1;
  end loop;
end $$;

-- Everything wrong with changing a member's handle to this one (handleFormatError, the 30-day
-- limit and availability), in the app's words. Empty when the change is fine.
create function private.handle_change_problems(target uuid, next text) returns text[]
language plpgsql stable security definer set search_path = '' as $$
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

-- Makes the change once it has been checked: holds the old handle for 90 days, records the time
-- (which starts the 30-day wait again, as in the app) and logs it.
create function private.apply_handle_change(target uuid, old_handle text, next text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.handle_holds where handle = next and profile_id = target;
  insert into private.handle_holds (handle, profile_id, held_until) values (lower(old_handle), target, now() + interval '90 days')
    on conflict (handle) do update set profile_id = excluded.profile_id, held_until = excluded.held_until;
  update public.profiles set handle = next, handle_changed_at = now() where id = target;
  perform private.write_audit('member',
    case when target = auth.uid() then private.display_name_of(target) || ' changed their handle'
      else 'Changed ' || private.display_name_of(target) || '''s handle' end,
    '@' || old_handle || ' → @' || next);
end $$;

-- Change your handle (Settings), or anyone's as a Super Admin. Problems come back one per line.
create function public.change_handle(new_handle text, member uuid default null) returns public.profiles
language plpgsql security definer set search_path = '' as $$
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

-- Where an old handle points now, for 90 days after a change, so old links still find the profile.
create function public.resolve_handle(h text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.handle::text from public.profiles p where p.handle operator(extensions.=) h::extensions.citext and p.deleted_at is null),
    (select p.handle::text from private.handle_holds x join public.profiles p on p.id = x.profile_id
      where x.handle = lower(h) and x.held_until > now() and p.deleted_at is null))
$$;

-- 2. Checks shared by profile saves and onboarding ---------------------------------------------------

-- basicsSchema: name, location and pronouns.
create function private.basics_problems(d jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  problems text[] := '{}';
  name text := btrim(coalesce(d->>'displayName', ''));
  place text := btrim(coalesce(d->>'location', ''));
  pron text := btrim(coalesce(d->>'pronouns', ''));
begin
  if char_length(name) < 2 then problems := problems || 'Add your name (at least 2 characters).'::text;
  elsif char_length(name) > 60 then problems := problems || 'Keep your name under 60 characters.'::text; end if;
  if char_length(pron) > 30 then problems := problems || 'Keep your pronouns under 30 characters.'::text; end if;
  if char_length(place) < 2 then problems := problems || 'Add a city or region.'::text;
  elsif char_length(place) > 60 then problems := problems || 'Keep your location under 60 characters.'::text; end if;
  return problems;
end $$;

-- Rich text without its formatting marks, for counting. It removes at least as much as the app's
-- parser does, so the database never refuses a bio the form accepted.
create function private.plain_length(body text) returns int
language sql immutable set search_path = '' as $$
  select char_length(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(body, ''),
    '\(https?://[^)]*\)', '', 'g'), '^\s*([-+*]|[0-9]+\.)\s+', '', 'gn'), '[*_#>`~\[\]\\]', '', 'g'), '\s+', ' ', 'g')))
$$;

create function private.bio_problems(bio text) returns text[]
language sql immutable set search_path = '' as $$
  select case when char_length(btrim(coalesce(bio, ''))) > 1200 or private.plain_length(bio) > 400
    then array['Keep your bio under 400 characters.'] else '{}'::text[] end
$$;

-- A picture and its framing: { "path": "<storage path>" or "url": "https://…", "focusX", "focusY", "zoom" }.
create function private.picture_problem(p jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if p is null or p = 'null'::jsonb then return null; end if;
  if jsonb_typeof(p) <> 'object' then return 'That picture can’t be used.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('path', 'url', 'focusX', 'focusY', 'zoom') then return 'That picture can’t be used.'; end if;
  end loop;
  if (p ? 'path') = (p ? 'url') then return 'That picture can’t be used.'; end if;
  if p ? 'path' and (jsonb_typeof(p->'path') <> 'string' or (p->>'path') !~ '^[A-Za-z0-9][A-Za-z0-9/_.-]*$' or char_length(p->>'path') > 300 or (p->>'path') like '%..%') then
    return 'That picture can’t be used.';
  end if;
  if p ? 'url' and (jsonb_typeof(p->'url') <> 'string' or (p->>'url') !~ '^https://[^\s]{3,}$' or char_length(p->>'url') > 2000) then return 'That picture can’t be used.'; end if;
  if jsonb_typeof(p->'focusX') <> 'number' or jsonb_typeof(p->'focusY') <> 'number' or jsonb_typeof(p->'zoom') <> 'number'
     or (p->>'focusX')::numeric not between 0 and 100 or (p->>'focusY')::numeric not between 0 and 100 or (p->>'zoom')::numeric not between 1 and 3 then
    return 'That position can’t be used.';
  end if;
  return null;
end $$;

-- The taxonomy's role rules (roleSelectionSchemaFor), in the same words: 1 to 3 roles, exactly one
-- primary, ranks filled in order, no repeats, display labels the role allows, and only roles on
-- offer unless the member already holds them (keep).
create function private.role_selection_problems(sel jsonb, keep text[]) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  problems text[] := '{}';
  item jsonb;
  ranks int[] := '{}';
  ids text[] := '{}';
  r public.roles;
  shown text;
begin
  if sel is null or jsonb_typeof(sel) <> 'array' or jsonb_array_length(sel) = 0 then return array['Choose a primary role.']; end if;
  if jsonb_array_length(sel) > 3 then problems := problems || 'Choose at most 3 roles.'::text; end if;
  for item in select e from jsonb_array_elements(sel) e loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item->'roleId') is distinct from 'string'
       or jsonb_typeof(item->'rank') is distinct from 'number' or (item->>'rank') not in ('1', '2', '3') then
      return problems || 'Each role needs a role and a rank of 1, 2 or 3.'::text;
    end if;
    ranks := ranks || (item->>'rank')::int;
    ids := ids || (item->>'roleId');
  end loop;
  if (select array_agg(x order by x) from unnest(ranks) x) <> (select array_agg(g order by g) from generate_series(1, cardinality(ranks)) g) then
    problems := problems || 'Roles must be filled in order: primary, then secondary, then third.'::text;
  end if;
  if cardinality(ids) <> (select count(distinct x) from unnest(ids) x) then problems := problems || 'Each role can only be chosen once.'::text; end if;
  for item in select e from jsonb_array_elements(sel) e loop
    select * into r from public.roles ro where ro.id = item->>'roleId';
    if r.id is not null and jsonb_typeof(item->'displayLabel') = 'string' then
      shown := item->>'displayLabel';
      if not (shown = any (case when cardinality(r.display_labels) > 0 then r.display_labels else array[r.label] end)) then
        problems := problems || format('%s can''t be shown as "%s".', r.label, shown);
      end if;
    end if;
  end loop;
  for item in select e from jsonb_array_elements(sel) e loop
    select * into r from public.roles ro where ro.id = item->>'roleId';
    if r.id is null then problems := problems || ('Unknown role: ' || (item->>'roleId'));
    elsif not r.active and not (r.id = any (coalesce(keep, '{}'))) then problems := problems || (r.label || ' is no longer offered as a new choice.');
    end if;
  end loop;
  return problems;
end $$;

-- Problems, each once, in the order found, one per line (the app splits them back into a list).
create function private.raise_problems(problems text[]) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if cardinality(problems) > 0 then
    raise exception '%', array_to_string(array(select x from unnest(problems) with ordinality t(x, n) group by x order by min(n)), E'\n');
  end if;
end $$;

-- Replaces a member's roles with a checked selection.
create function private.replace_roles(target uuid, sel jsonb) returns void
language sql security definer set search_path = '' as $$
  delete from public.profile_roles where profile_id = target;
  insert into public.profile_roles (profile_id, role_id, rank, display_label)
    select target, e->>'roleId', (e->>'rank')::smallint, case when jsonb_typeof(e->'displayLabel') = 'string' then e->>'displayLabel' end
    from jsonb_array_elements(sel) e;
$$;

-- Role rules for direct writes too. Before each row: only roles on offer can be newly chosen, and the
-- display label must be one the role allows. After the statement's rows: ranks run 1, 2, 3 in order.
create function private.guard_profile_role() returns trigger
language plpgsql set search_path = '' as $$
declare r public.roles;
begin
  select * into r from public.roles ro where ro.id = new.role_id;
  if new.display_label is not null and r.id is not null
     and not (new.display_label = any (case when cardinality(r.display_labels) > 0 then r.display_labels else array[r.label] end)) then
    raise exception '% can''t be shown as "%".', r.label, new.display_label;
  end if;
  if not private.from_app_user() then return new; end if;
  if tg_op = 'UPDATE' and new.profile_id <> old.profile_id then raise exception 'That can''t be changed.'; end if;
  if (tg_op = 'INSERT' or new.role_id <> old.role_id) and r.id is not null and not r.active then
    raise exception '% is no longer offered as a new choice.', r.label;
  end if;
  return new;
end $$;

create function private.check_profile_role_order() returns trigger
language plpgsql set search_path = '' as $$
declare
  who uuid := case when tg_op = 'DELETE' then old.profile_id else new.profile_id end;
  ranks int[] := array(select pr.rank from public.profile_roles pr where pr.profile_id = who order by pr.rank);
begin
  if cardinality(ranks) > 0 and ranks <> array(select g from generate_series(1, cardinality(ranks)) g) then
    raise exception 'Roles must be filled in order: primary, then secondary, then third.';
  end if;
  return null;
end $$;

create trigger guard_profile_role before insert or update on public.profile_roles for each row execute function private.guard_profile_role();
create trigger check_profile_role_order after insert or update or delete on public.profile_roles for each row execute function private.check_profile_role_order();

-- Save a profile's basics, bio and roles in one step (the app's updateProfile), yours or anyone's as
-- a Super Admin. Every rule is checked again here; problems come back one per line. Tier, platform
-- role and Lab membership are not part of a profile save and can't be changed through it.
create function public.save_profile(profile jsonb, member uuid default null) returns public.profiles
language plpgsql security definer set search_path = '' as $$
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

-- Profiles: the earlier guard, plus the account rules. Handles change only through change_handle()
-- or save_profile(), so the reserved-word, hold and 30-day rules can't be skipped; nobody resets
-- their own 30-day clock; onboarding progress is recorded by save_onboarding_step(); and a deleted
-- account can't be edited. Direct edits of the basics follow the same limits as the form.
create or replace function private.guard_profile() returns trigger
language plpgsql set search_path = '' as $$
declare problems text[] := '{}';
begin
  if not private.from_app_user() then return new; end if;
  if old.deleted_at is not null then raise exception 'This account was deleted.'; end if;
  if new.id <> old.id or new.created_at <> old.created_at or new.deleted_at is distinct from old.deleted_at
     or new.handle_changed_at is distinct from old.handle_changed_at then
    raise exception 'That can''t be changed.';
  end if;
  if new.platform_role <> old.platform_role or new.tier <> old.tier then
    if not private.is_super_admin() then raise exception 'Only the super-admin can change roles and tiers.'; end if;
    if 'super_admin' in (new.platform_role, old.platform_role) then raise exception 'The super-admin role can''t be given or taken here.'; end if;
  end if;
  if old.id <> auth.uid() and not private.is_super_admin() then
    -- Moderators may change other members' pictures, and nothing else.
    if (to_jsonb(new) - 'avatar' - 'banner') <> (to_jsonb(old) - 'avatar' - 'banner') then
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

-- 3. Guided onboarding ---------------------------------------------------------------------------------

-- Profile photo, cover image, name and location, roles, short bio (plan, section 2c). Every step
-- can be skipped and finished later.
create function private.onboarding_steps() returns text[]
language sql immutable set search_path = '' as $$
  select array['photo', 'cover', 'basics', 'roles', 'bio']
$$;

-- Where a member is: done and skipped steps, the step to resume at, and what's still left.
create function private.onboarding_json(p public.profiles) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'steps', to_jsonb(private.onboarding_steps()),
    'done', to_jsonb(p.onboarding_done),
    'skipped', to_jsonb(p.onboarding_skipped),
    'next', (select s from unnest(private.onboarding_steps()) with ordinality t(s, n)
             where not (s = any (p.onboarding_done)) and not (s = any (p.onboarding_skipped)) order by n limit 1),
    'left', to_jsonb(array(select s from unnest(private.onboarding_steps()) with ordinality t(s, n) where not (s = any (p.onboarding_done)) order by n)),
    'finishedAt', p.onboarding_finished_at)
$$;

create function public.get_onboarding() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  select * into p from public.profiles x where x.id = auth.uid();
  if p.id is null or p.deleted_at is not null then raise exception 'Sign in to set up your profile.'; end if;
  return private.onboarding_json(p);
end $$;

-- Save one setup step, or skip it to finish later. The data for each step:
--   photo  { "avatar": <picture> }        cover  { "banner": <picture> }
--   basics { "displayName", "location", "pronouns" }
--   roles  { "roles": [{ "roleId", "rank", "displayLabel"? }] }
--   bio    { "bio", "openToCollaborate"? }
create function public.save_onboarding_step(step text, data jsonb default '{}', skip boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.profiles;
  d jsonb := coalesce(data, '{}');
  keep text[];
begin
  if me is null then raise exception 'Sign in to set up your profile.'; end if;
  select * into p from public.profiles x where x.id = me for update;
  if p.id is null or p.deleted_at is not null then raise exception 'Profile not found.'; end if;
  if step is null or not (step = any (private.onboarding_steps())) then raise exception 'That setup step doesn''t exist.'; end if;

  if skip then
    if not (step = any (p.onboarding_done)) then
      update public.profiles set onboarding_skipped = array_append(array_remove(onboarding_skipped, step), step) where id = me;
    end if;
  else
    if jsonb_typeof(d) <> 'object' then raise exception 'Nothing to save.'; end if;
    case step
      when 'photo' then
        if d->'avatar' is null or d->'avatar' = 'null'::jsonb then raise exception 'Choose a photo, or skip this step.'; end if;
        perform private.raise_problems(array_remove(array[private.picture_problem(d->'avatar')], null));
        update public.profiles set avatar = d->'avatar' where id = me;
      when 'cover' then
        if d->'banner' is null or d->'banner' = 'null'::jsonb then raise exception 'Choose a cover image, or skip this step.'; end if;
        perform private.raise_problems(array_remove(array[private.picture_problem(d->'banner')], null));
        update public.profiles set banner = d->'banner' where id = me;
      when 'basics' then
        perform private.raise_problems(private.basics_problems(d));
        update public.profiles set display_name = btrim(d->>'displayName'), location = btrim(d->>'location'),
          pronouns = nullif(btrim(coalesce(d->>'pronouns', '')), '') where id = me;
      when 'roles' then
        keep := array(select pr.role_id from public.profile_roles pr where pr.profile_id = me);
        perform private.raise_problems(private.role_selection_problems(d->'roles', keep));
        perform private.replace_roles(me, d->'roles');
      when 'bio' then
        if private.plain_length(d->>'bio') = 0 then raise exception 'Write a line or two, or skip this step.'; end if;
        if d ? 'openToCollaborate' and jsonb_typeof(d->'openToCollaborate') <> 'boolean' then raise exception 'Say whether you''re open to collaborate.'; end if;
        perform private.raise_problems(private.bio_problems(d->>'bio'));
        update public.profiles set bio = btrim(d->>'bio'),
          open_to_collaborate = coalesce((d->>'openToCollaborate')::boolean, open_to_collaborate) where id = me;
    end case;
    update public.profiles set onboarding_done = array_append(array_remove(onboarding_done, step), step),
      onboarding_skipped = array_remove(onboarding_skipped, step) where id = me;
  end if;

  update public.profiles set onboarding_finished_at = now()
    where id = me and onboarding_finished_at is null
      and private.onboarding_steps() <@ (onboarding_done || onboarding_skipped);
  select * into p from public.profiles x where x.id = me;
  return private.onboarding_json(p);
end $$;

-- 4. Personal settings ---------------------------------------------------------------------------------

-- MemberSettings in src/core/settings/settingsStore.ts, one row per member, readable and changeable
-- by that member only. Lab application updates are always on, so they have no switch.
create table public.account_settings (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  theme text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  notify_mentions boolean not null default true,
  notify_comments boolean not null default true,
  notify_events boolean not null default true,
  notify_space_activity boolean not null default false,
  email_digest text not null default 'weekly' check (email_digest in ('daily', 'weekly', 'off')),
  profile_visible_to text not null default 'members' check (profile_visible_to in ('everyone', 'members')),
  who_can_tag text not null default 'everyone' check (who_can_tag in ('everyone', 'shared', 'nobody')),
  who_can_message text not null default 'shared' check (who_can_message in ('everyone', 'shared', 'nobody')),
  show_location boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.account_settings (profile_id) select id from public.profiles where deleted_at is null on conflict do nothing;

create function private.touch_account_settings() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.profile_id <> old.profile_id then raise exception 'That can''t be changed.'; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger touch_account_settings before update on public.account_settings for each row execute function private.touch_account_settings();

alter table public.account_settings enable row level security;
create policy "see your own settings" on public.account_settings for select using (profile_id = auth.uid());
create policy "change your own settings" on public.account_settings for update using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- "Who can tag me" (canTagMember): any member, people who share a Space other than the Lounge, or
-- nobody. Nobody tags themselves. Used by @mentions (milestone 3) and the @ suggestions.
create function private.can_tag(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null or target is null or target = auth.uid() then false
    when not exists (select 1 from public.profiles p where p.id = target and p.deleted_at is null) then false
    else case coalesce((select s.who_can_tag from public.account_settings s where s.profile_id = target), 'everyone')
      when 'everyone' then true
      when 'nobody' then false
      else exists (
        select 1 from public.space_members a
        join public.space_members b on b.space_id = a.space_id
        join public.spaces sp on sp.id = a.space_id
        where a.profile_id = auth.uid() and b.profile_id = target and sp.kind <> 'lounge')
    end
  end
$$;

create function public.can_tag_member(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_tag(target)
$$;

-- New accounts: the milestone 1 sign-up step, now with handles from first and last name (Google and
-- Facebook send given and family names; the email form sends first_name and last_name), numbering
-- that skips reserved and held handles, and a settings row.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  first_name text := btrim(coalesce(meta->>'first_name', meta->>'given_name', ''));
  last_name text := btrim(coalesce(meta->>'last_name', meta->>'family_name', ''));
  full_name text := btrim(coalesce(nullif(btrim(meta->>'display_name'), ''), nullif(btrim(meta->>'full_name'), ''),
    nullif(btrim(meta->>'name'), ''), btrim(first_name || ' ' || last_name)));
  name text;
  base text;
begin
  name := left(coalesce(nullif(full_name, ''), nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Member'), 80);
  if first_name = '' and last_name = '' then
    -- "Maya Okafor" gives Maya and Okafor; an email address gives its first part.
    first_name := split_part(regexp_replace(name, '\s+', ' ', 'g'), ' ', 1);
    last_name := substr(regexp_replace(name, '\s+', ' ', 'g'), char_length(first_name) + 2);
  end if;
  base := case when coalesce(meta->>'handle', '') <> '' then left(regexp_replace(lower(meta->>'handle'), '[^a-z0-9]', '', 'g'), 30)
    else private.handle_from_name(first_name, last_name) end;
  insert into public.profiles (id, handle, display_name) values (new.id, private.next_free_handle(base), name);
  insert into public.account_settings (profile_id) values (new.id);
  -- Everyone is in the Lounge (Joey, 2026-11-11), in the same step as the account itself.
  insert into public.space_members (space_id, profile_id)
    select s.id, new.id from public.spaces s where s.kind = 'lounge';
  return new;
end $$;

-- 5. Account deletion and data export ------------------------------------------------------------------

-- Deleted accounts waiting for a server job to remove their sign-in (email, password, Google or
-- Facebook link) from Supabase Auth. Only the server's service role reads it.
create table public.account_deletions (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  requested_at timestamptz not null default now(),
  sign_in_removed_at timestamptz
);
alter table public.account_deletions enable row level security;

-- A deleted account can't add anything, even with a sign-in that hasn't expired yet, and nobody can
-- add a deleted account to a Space or give it roles.
create function private.refuse_deleted_account() returns trigger
language plpgsql set search_path = '' as $$
begin
  if private.from_app_user() and exists (select 1 from public.profiles p where p.deleted_at is not null
      and p.id in (auth.uid(), (to_jsonb(new)->>'profile_id')::uuid)) then
    raise exception 'This account was deleted.';
  end if;
  return new;
end $$;
create trigger refuse_deleted_account before insert on public.posts for each row execute function private.refuse_deleted_account();
create trigger refuse_deleted_account before insert on public.comments for each row execute function private.refuse_deleted_account();
create trigger refuse_deleted_account before insert on public.reactions for each row execute function private.refuse_deleted_account();
create trigger refuse_deleted_account before insert on public.space_members for each row execute function private.refuse_deleted_account();
create trigger refuse_deleted_account before insert on public.profile_roles for each row execute function private.refuse_deleted_account();
create trigger refuse_deleted_account before insert on public.profile_reels for each row execute function private.refuse_deleted_account();
create trigger refuse_deleted_account before insert on public.events for each row execute function private.refuse_deleted_account();
create trigger refuse_deleted_account before insert on public.projects for each row execute function private.refuse_deleted_account();

-- Delete your own account. Type your handle to confirm. What happens, in one step:
--   * your posts (with the comments and reactions on them), comments, reactions, reels, roles,
--     settings and Space memberships are removed for good;
--   * your profile stays as "Deleted member" with no picture, bio or location, so the Lab decision
--     history and the audit log still read correctly; your Lab answers and the notes on them go;
--   * your old handle is held for 90 days so nobody can pose as you;
--   * your sign-in sessions end, and a server job removes the sign-in itself.
-- The super-admin account can't be deleted here. Events and projects you created stay for the
-- community (they're community listings, not personal posts).
create function public.request_account_deletion(confirm_handle text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.profiles;
begin
  if me is null then raise exception 'Sign in to delete your account.'; end if;
  select * into p from public.profiles x where x.id = me for update;
  if p.id is null then raise exception 'Profile not found.'; end if;
  if p.deleted_at is not null then raise exception 'This account is already deleted.'; end if;
  if p.platform_role = 'super_admin' then raise exception 'The super-admin account can''t be deleted here.'; end if;
  if lower(regexp_replace(btrim(coalesce(confirm_handle, '')), '^@', '')) <> lower(p.handle::text) then
    raise exception 'Type your handle to confirm.';
  end if;

  delete from public.posts where author_id = me;
  delete from public.comments where author_id = me;
  delete from public.reactions where profile_id = me;
  delete from public.profile_reels where profile_id = me;
  delete from public.profile_roles where profile_id = me;
  delete from public.space_moderators where profile_id = me;
  delete from public.space_members where profile_id = me;
  delete from public.account_settings where profile_id = me;
  update public.lab_applications set answers = '{"removed": "Deleted with the account"}'::jsonb, reviewer_message = null where profile_id = me;
  update public.lab_application_events set note = null where application_id in (select a.id from public.lab_applications a where a.profile_id = me);

  delete from private.handle_holds where profile_id = me;
  insert into private.handle_holds (handle, profile_id, held_until) values (lower(p.handle::text), me, now() + interval '90 days')
    on conflict (handle) do update set profile_id = excluded.profile_id, held_until = excluded.held_until;
  update public.profiles set
    handle = 'deleted-' || left(replace(me::text, '-', ''), 12), display_name = 'Deleted member', pronouns = null, location = '', bio = '',
    avatar = null, banner = null, open_to_collaborate = false, platform_role = 'member', tier = 'community', deleted_at = now()
    where id = me;
  insert into public.account_deletions (profile_id) values (me);
  perform private.write_audit('member', 'A member deleted their account');

  -- End their sign-in sessions where Supabase Auth's tables are reachable (not in the test stand-in).
  begin
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using me; end if;
    if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id = $1' using me::text; end if;
  exception when insufficient_privilege or undefined_column or undefined_table then null;
  end;
end $$;

-- Everything the Collective holds about you, as one JSON document (the Settings "Download my data").
-- The audit log isn't included: its entries describe other members too.
create function public.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.profiles;
begin
  if me is null then raise exception 'Sign in to download your data.'; end if;
  select * into p from public.profiles x where x.id = me;
  if p.id is null then raise exception 'Profile not found.'; end if;
  return jsonb_build_object(
    'format', 'Indie Film Collective data export, version 1',
    'exportedAt', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'createdAt', u.created_at) from auth.users u where u.id = me),
    'profile', to_jsonb(p),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('roleId', pr.role_id, 'role', r.label, 'rank', pr.rank, 'displayLabel', pr.display_label) order by pr.rank)
      from public.profile_roles pr join public.roles r on r.id = pr.role_id where pr.profile_id = me), '[]'),
    'reels', coalesce((select jsonb_agg(to_jsonb(x) - 'profile_id' order by x.section, x.position) from public.profile_reels x where x.profile_id = me), '[]'),
    'settings', (select to_jsonb(s) - 'profile_id' from public.account_settings s where s.profile_id = me),
    'onboarding', private.onboarding_json(p),
    'previousHandles', coalesce((select jsonb_agg(jsonb_build_object('handle', h.handle, 'heldUntil', h.held_until)) from private.handle_holds h where h.profile_id = me), '[]'),
    'spaces', coalesce((select jsonb_agg(jsonb_build_object('space', sp.name, 'slug', sp.slug, 'joinedAt', m.joined_at,
        'moderator', exists (select 1 from public.space_moderators sm where sm.space_id = m.space_id and sm.profile_id = me)) order by m.joined_at)
      from public.space_members m join public.spaces sp on sp.id = m.space_id where m.profile_id = me), '[]'),
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'space', sp.name, 'visibility', x.visibility, 'body', x.body, 'media', x.media,
        'createdAt', x.created_at, 'editedAt', x.edited_at, 'hiddenAt', x.hidden_at) order by x.created_at)
      from public.posts x left join public.spaces sp on sp.id = x.space_id where x.author_id = me), '[]'),
    'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'postId', c.post_id, 'body', c.body, 'createdAt', c.created_at,
        'editedAt', c.edited_at, 'hiddenAt', c.hidden_at) order by c.created_at) from public.comments c where c.author_id = me), '[]'),
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('postId', r.post_id, 'kind', r.kind, 'at', r.created_at) order by r.created_at)
      from public.reactions r where r.profile_id = me), '[]'),
    'labApplication', (select jsonb_build_object('status', a.status, 'answers', a.answers, 'reviewerMessage', a.reviewer_message,
        'submittedAt', a.submitted_at, 'updatedAt', a.updated_at,
        'history', coalesce((select jsonb_agg(jsonb_build_object('action', e.action, 'at', e.at, 'note', e.note) order by e.at)
          from public.lab_application_events e where e.application_id = a.id), '[]'))
      from public.lab_applications a where a.profile_id = me),
    'eventsCreated', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'startsAt', e.starts_at, 'status', e.status) order by e.starts_at)
      from public.events e where e.created_by = me), '[]'),
    'projectsOwned', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'kind', x.kind, 'status', x.status) order by x.created_at)
      from public.projects x where x.owner_id = me), '[]')
  );
end $$;

-- API access -----------------------------------------------------------------------------------------

revoke execute on function public.change_handle(text, uuid), public.resolve_handle(text), public.save_profile(jsonb, uuid),
  public.get_onboarding(), public.save_onboarding_step(text, jsonb, boolean), public.can_tag_member(uuid),
  public.request_account_deletion(text), public.export_my_data() from public, anon;
grant execute on function public.change_handle(text, uuid), public.save_profile(jsonb, uuid), public.get_onboarding(),
  public.save_onboarding_step(text, jsonb, boolean), public.can_tag_member(uuid), public.request_account_deletion(text),
  public.export_my_data() to authenticated;
grant execute on function public.resolve_handle(text) to anon, authenticated;

revoke all on public.account_settings, public.account_deletions from anon, authenticated;
grant select, update on public.account_settings to authenticated;
grant all on public.account_settings, public.account_deletions to service_role;
