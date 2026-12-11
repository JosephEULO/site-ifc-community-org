-- Phase 2: the Admin tab on member profiles (Joey, 2026-11-12, "Add it to profiles").
--   * profiles.show_avatar: draw the profile picture over the banner (default on). The owner, community
--     moderators and Super Admins change it: the same people who may change the profile's pictures
--     (the update policy already limits updates to the owner and moderators; guard_profile lets
--     moderators change the pictures and this switch, and nothing else).
--   * Each change is in the audit log: "Turned off the profile picture on the banner of Maya Okafor".
--   * profile_page() returns the switch with the full profile (a profile card has no banner).
-- Undo: supabase/rollbacks/20261112101600_profile_admin.down.sql

alter table public.profiles add column show_avatar boolean not null default true;
comment on column public.profiles.show_avatar is 'Draw the profile picture over the banner (default on). The owner, moderators and Super Admins change it.';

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

create or replace function private.audit_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return null; end if;
  if new.platform_role <> old.platform_role then
    perform private.write_audit('member', case when new.platform_role = 'moderator'
      then 'Made ' || new.display_name || ' a moderator' else 'Removed ' || new.display_name || ' as a moderator' end);
  end if;
  if new.tier <> old.tier then
    perform private.write_audit('member', 'Changed ' || new.display_name || '''s tier', old.tier || ' to ' || new.tier);
  end if;
  if new.show_avatar <> old.show_avatar then
    perform private.write_audit('member', case when new.show_avatar then 'Turned on' else 'Turned off' end
      || ' the profile picture on the banner of ' || new.display_name);
  end if;
  if new.id <> auth.uid() then
    if new.avatar is distinct from old.avatar then
      perform private.write_audit('member', case when new.avatar is null then 'Removed ' else 'Changed ' end || new.display_name || '''s profile picture');
    end if;
    if new.banner is distinct from old.banner then
      perform private.write_audit('member', case when new.banner is null then 'Removed ' else 'Changed ' end || new.display_name || '''s banner');
    end if;
  end if;
  return null;
end $$;

create or replace function public.profile_page(h text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  current_handle text := public.resolve_handle(h);
  p public.profiles;
  roles jsonb;
  card jsonb;
  full_view boolean;
begin
  if current_handle is null then return null; end if;
  select * into p from public.profiles x where x.handle operator(extensions.=) current_handle::extensions.citext and x.deleted_at is null;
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
