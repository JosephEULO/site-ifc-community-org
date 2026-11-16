-- Undo 20261116140000_members_directory. The member card and community_stats() go back to what they were; the new
-- tables, functions and the availability column are dropped (saved members, spotlight picks and verified checks go).
create or replace function private.member_card(p public.profiles) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar,
      'platform_role', p.platform_role, 'is_ai', p.is_ai, 'ai_tag', p.ai_tag,
      'profile_roles', coalesce((select jsonb_agg(jsonb_build_object('role_id', pr.role_id, 'rank', pr.rank, 'display_label', pr.display_label) order by pr.rank)
        from public.profile_roles pr where pr.profile_id = p.id), '[]'))
    || case when private.sees_full_profile(p.id) then jsonb_build_object('location', p.location, 'pronouns', p.pronouns,
         'open_to_collaborate', p.open_to_collaborate, 'created_at', p.created_at) else '{}'::jsonb end
$$;
create or replace function public.community_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'members', (select count(*) from public.profiles p where p.deleted_at is null and p.trashed_at is null and not coalesce(p.is_ai, false)),
    'projects', (select count(*) from public.projects x where x.trashed_at is null),
    'upcomingEvents', (select count(*) from public.events e where e.trashed_at is null and e.status = 'scheduled' and e.starts_at >= now())
  )
$$;
drop function private.location_place(text);
drop function public.save_my_availability(text);
drop function public.set_member_verified(uuid, boolean);
drop function public.toggle_member_bookmark(uuid);
drop function public.save_member_spotlight(uuid, text);
drop function public.remove_member_spotlight(uuid);
drop function public.save_directory_settings(int);
drop table public.directory_settings;
drop table public.member_spotlights;
drop table public.member_bookmarks;
drop table public.member_verifications;
alter table public.profiles drop column availability;
