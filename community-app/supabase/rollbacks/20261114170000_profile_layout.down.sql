-- Undoes 20261114170000_profile_layout.sql. Lounge members it added stay in the Lounge (as sign-up would have put them).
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
drop function public.save_profile_layout(uuid, jsonb);
alter table public.profiles drop constraint profiles_layout_valid;
alter table public.profiles drop column layout;
drop function private.profile_layout_ok(jsonb);
