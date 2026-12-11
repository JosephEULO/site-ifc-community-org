-- Phase 2, milestone 2: profile pages are for members, unless the member says otherwise
-- (Joey, 2026-11-12, decision 1). A member's "Who can see my profile" setting
-- (account_settings.profile_visible_to) is "members" by default.
--   * Signed-out visitors can always read a profile CARD: name, handle, picture and roles (plus the
--     moderator badge), so public posts, comments and listings still show who wrote them.
--   * The FULL profile (pronouns, location, bio, cover, collaboration status, portfolio reels and the
--     rest) reaches a visitor only when its owner chose "Everyone, including visitors".
--   * Signed-in members see full profiles, as before.
-- How: visitors keep select on the card columns of public.profiles only (column privileges), so no
-- query of theirs can reach the other columns, whatever it joins or embeds. Full profiles reach
-- visitors through public.profile_page(), which checks the owner's setting. Reels follow the same
-- rule in their row-level security.
-- Undo: supabase/rollbacks/20261112100800_profile_visibility.down.sql

-- Whether a profile's owner lets visitors see all of it.
create function private.profile_is_public(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.profile_visible_to = 'everyone'
    from public.account_settings s join public.profiles p on p.id = s.profile_id
    where s.profile_id = target and p.deleted_at is null), false)
$$;

-- Whether the person asking may see this profile in full: any signed-in member, or anyone when the
-- owner made it public.
create function private.sees_full_profile(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null or private.profile_is_public(target)
$$;

-- 1. The profiles table: visitors read the card columns only ------------------------------------------

revoke select on public.profiles from anon;
grant select (id, handle, display_name, avatar, platform_role) on public.profiles to anon;

-- 2. Portfolio reels are part of the full profile ------------------------------------------------------

drop policy "reels are public" on public.profile_reels;
create policy "reels follow who can see the profile" on public.profile_reels for select
  using (private.sees_full_profile(profile_id));

-- 3. One read for a profile page -------------------------------------------------------------------------

-- A profile by its handle (or an old handle still held for its owner), shaped like a profiles row with
-- its roles. "full" says whether the person asking sees the whole profile; when it's false, only the
-- card fields are in "profile", and "membersOnly" says why. Null when there's no such member.
create function public.profile_page(h text) returns jsonb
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
        'pronouns', p.pronouns, 'location', p.location, 'bio', p.bio, 'banner', p.banner,
        'open_to_collaborate', p.open_to_collaborate, 'handle_changed_at', p.handle_changed_at, 'created_at', p.created_at)
      else card end);
end $$;

revoke execute on function public.profile_page(text) from public;
grant execute on function public.profile_page(text) to anon, authenticated;
