-- Rollback for 20261115120000_profile_skills.sql: puts the directory and profile page back as they were and removes skills.
-- Members' saved skills are deleted with the column.

drop function if exists public.find_members(text, text, text, text, boolean, uuid, text);
create function public.find_members(role text default null, category text default null, department text default null,
  query text default null, primary_only boolean default false, space uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := lower(btrim(coalesce(query, '')));
  signed_in boolean := auth.uid() is not null;
begin
  if space is not null then
    if not private.can_see_space(space) or not private.can_see_space_members(space) then return null; end if;
  elsif not coalesce((select m.enabled from public.community_modules m where m.id = 'members'), true) then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(private.member_card(x.prof) order by x.display_name, x.handle) from (
    select p as prof, p.display_name, p.handle from public.profiles p
    where p.deleted_at is null and p.trashed_at is null and not p.is_ai
      and (space is null or exists (select 1 from public.space_members sm where sm.space_id = space and sm.profile_id = p.id))
      and (role is null and category is null and department is null or exists (
        select 1 from public.profile_roles pr join public.roles r on r.id = pr.role_id
        where pr.profile_id = p.id and (not primary_only or pr.rank = 1)
          and (role is null or r.id = role) and (category is null or r.category_id = category)
          and (department is null or r.department_id = department)))
      and (q = '' or lower(p.display_name) like '%' || q || '%' or lower(p.handle::text) like '%' || q || '%'
        -- Visitors can't search by what their card leaves out, such as a location.
        or (signed_in or private.profile_is_public(p.id)) and lower(p.location) like '%' || q || '%'
        or exists (
          select 1 from public.profile_roles pr join public.roles r on r.id = pr.role_id join public.role_categories c on c.id = r.category_id
          where pr.profile_id = p.id and (not primary_only or pr.rank = 1)
            and (lower(r.label) like '%' || q || '%' or lower(c.label) like '%' || q || '%' or lower(coalesce(pr.display_label, '')) like '%' || q || '%'
              or exists (select 1 from unnest(r.aliases || r.display_labels) a where lower(a) like '%' || q || '%'))))
    order by p.display_name, p.handle
    limit 500) x), '[]'::jsonb);
end $$;
revoke execute on function public.find_members(text, text, text, text, boolean, uuid) from public;
grant execute on function public.find_members(text, text, text, text, boolean, uuid) to anon, authenticated;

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

drop function if exists public.save_profile_skills(uuid, text[]);
alter table public.profiles drop constraint if exists profiles_skills_valid;
alter table public.profiles drop column if exists skills;
drop function if exists private.profile_skills_ok(text[]);
