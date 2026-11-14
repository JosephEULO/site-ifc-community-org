-- Profile layout and the Lounge (Joey, 2026-11-14).
--   1. "Allow the user to move sections to different columns": profiles.layout says which column each profile section
--      sits in, and in what order. The member, moderators and the Super Admin change it through save_profile_layout(),
--      with staff changes in the Audit log, like other staff edits. The app's src/core/profile/layout.ts has the same
--      rules; an empty layout means the usual one.
--   2. "All members regardless of tier should be added to Lounge": sign-up already puts every new member in the Lounge,
--      in the same step as the account, and nobody can leave it. This adds anyone who is somehow missing (AI guides stay
--      out of Spaces, as before).

-- 1. The layout ---------------------------------------------------------------------------------------------------

create function private.profile_layout_ok(layout jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select layout = '{}'::jsonb or (
    jsonb_typeof(layout) = 'object'
    and (select count(*) from jsonb_object_keys(layout)) = 2
    and jsonb_typeof(layout->'side') = 'array' and jsonb_typeof(layout->'main') = 'array'
    and (select coalesce(array_agg(x order by x), '{}') from (
          select jsonb_array_elements_text(layout->'side') x union all select jsonb_array_elements_text(layout->'main')) all_ids)
        = array['about', 'links', 'portfolio', 'posts', 'roles'])
$$;

alter table public.profiles add column layout jsonb not null default '{}'::jsonb;
alter table public.profiles add constraint profiles_layout_valid check (private.profile_layout_ok(layout));

create function public.save_profile_layout(member uuid, layout jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare old public.profiles;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into old from public.profiles p where p.id = member and p.deleted_at is null;
  if old.id is null then raise exception 'Profile not found.'; end if;
  if not private.can_edit_profile(member) then raise exception 'You can only arrange your own profile.'; end if;
  if layout is null or not private.profile_layout_ok(layout) or layout = '{}'::jsonb then
    raise exception 'Every section has to appear once. Reload and try again.';
  end if;
  if old.layout = layout then return; end if;
  update public.profiles p set layout = save_profile_layout.layout where p.id = member;
  if member <> auth.uid() then
    perform private.write_audit_about('member', 'Edited ' || old.display_name || '''s profile', 'member', member::text,
      jsonb_build_object('layout', old.layout), jsonb_build_object('layout', layout), 'Changed the section layout');
  end if;
end $$;

-- The profile page carries the layout to whoever sees the full profile (as 20261114160000, plus 'layout').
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
        'open_to_collaborate', p.open_to_collaborate, 'links', p.links, 'portfolio', p.portfolio, 'layout', p.layout,
        'handle_changed_at', p.handle_changed_at, 'created_at', p.created_at)
      else card end);
end $$;

revoke execute on function private.profile_layout_ok(jsonb) from public, anon, authenticated;
grant execute on function private.profile_layout_ok(jsonb) to authenticated, service_role;
revoke execute on function public.save_profile_layout(uuid, jsonb) from public, anon;
grant execute on function public.save_profile_layout(uuid, jsonb) to authenticated, service_role;

-- 2. Everyone in the Lounge ------------------------------------------------------------------------------------------

insert into public.space_members (space_id, profile_id)
select s.id, p.id from public.spaces s cross join public.profiles p
where s.kind = 'lounge' and p.deleted_at is null and not p.is_ai
  and not exists (select 1 from public.space_members sm where sm.space_id = s.id and sm.profile_id = p.id);
