-- Undo 20261112100800_profile_visibility.sql: profiles and reels are readable in full by everyone
-- again, as after 20261112100700_accounts.sql. Members' settings are kept.
drop function if exists public.profile_page(text);

drop policy if exists "reels follow who can see the profile" on public.profile_reels;
create policy "reels are public" on public.profile_reels for select using (true);

revoke select (id, handle, display_name, avatar, platform_role) on public.profiles from anon;
grant select on public.profiles to anon;

drop function if exists private.sees_full_profile(uuid), private.profile_is_public(uuid);
