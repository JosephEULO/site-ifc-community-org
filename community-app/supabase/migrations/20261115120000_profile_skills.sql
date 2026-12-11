-- Skills, separate from roles (Joey, 2026-11-15: "Lets make skills seperate from roles. and list them on members profiles").
-- Roles say what someone is (Director, Actor); skills say what they can do (Steadicam, Color grading, Stage combat).
--   1. profiles.skills: up to 25, each 1 to 40 characters, no repeats (ignoring case). src/core/profile/skills.ts has the
--      same rules and the suggested list.
--   2. save_profile_skills(): the member, moderators and the Super Admin, with staff changes in the Audit log, like
--      the section layout.
--   3. profile_page() carries the skills to whoever sees the full profile.
--   4. find_members() can filter by a skill, and the directory search also matches skills (only on profiles the
--      searcher can see in full, like the location).

-- 1. The column ------------------------------------------------------------------------------------------------------

create function private.profile_skills_ok(skills text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(cardinality(skills), 0) <= 25
    and not exists (select 1 from unnest(skills) s where s is null or char_length(btrim(s)) not between 1 and 40 or s <> btrim(s))
    and (select count(*) from unnest(skills) s) = (select count(distinct lower(s)) from unnest(skills) s)
$$;

alter table public.profiles add column skills text[] not null default '{}';
alter table public.profiles add constraint profiles_skills_valid check (private.profile_skills_ok(skills));

-- 2. Saving them -----------------------------------------------------------------------------------------------------

create function public.save_profile_skills(member uuid, skills text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  old public.profiles;
  tidy text[];
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into old from public.profiles p where p.id = member and p.deleted_at is null;
  if old.id is null then raise exception 'Profile not found.'; end if;
  if not private.can_edit_profile(member) then raise exception 'You can only change your own skills.'; end if;
  -- Trim each one, squeeze spaces, drop empties and repeats (ignoring case), keep the order given.
  select coalesce(array_agg(s order by first_at), '{}') into tidy from (
    select min(s) as s, min(n) as first_at from (
      select regexp_replace(btrim(x), '\s+', ' ', 'g') as s, n from unnest(coalesce(skills, '{}')) with ordinality as t(x, n)
    ) a where s <> '' group by lower(s)
  ) b;
  if cardinality(tidy) > 25 then raise exception 'Up to 25 skills.'; end if;
  if exists (select 1 from unnest(tidy) s where char_length(s) > 40) then raise exception 'Each skill can be up to 40 characters.'; end if;
  if old.skills = tidy then return; end if;
  update public.profiles p set skills = tidy where p.id = member;
  if member <> auth.uid() then
    perform private.write_audit_about('member', 'Edited ' || old.display_name || '''s profile', 'member', member::text,
      jsonb_build_object('skills', old.skills), jsonb_build_object('skills', tidy), 'Changed their skills');
  end if;
end $$;

-- 3. The profile page (as 20261114170000, plus 'skills') -------------------------------------------------------------------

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
        'open_to_collaborate', p.open_to_collaborate, 'links', p.links, 'portfolio', p.portfolio, 'layout', p.layout, 'skills', p.skills,
        'handle_changed_at', p.handle_changed_at, 'created_at', p.created_at)
      else card end);
end $$;

-- 4. The directory (as 20261113140000, plus the skill filter and skills in the search) ---------------------------------------

drop function public.find_members(text, text, text, text, boolean, uuid);
create function public.find_members(role text default null, category text default null, department text default null,
  query text default null, primary_only boolean default false, space uuid default null, skill text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := lower(btrim(coalesce(query, '')));
  sk text := lower(btrim(coalesce(skill, '')));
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
        -- Skills, like the location, only for people who can see the full profile.
        or (signed_in or private.profile_is_public(p.id)) and exists (select 1 from unnest(p.skills) s where lower(s) like '%' || q || '%')
        or exists (
          select 1 from public.profile_roles pr join public.roles r on r.id = pr.role_id join public.role_categories c on c.id = r.category_id
          where pr.profile_id = p.id and (not primary_only or pr.rank = 1)
            and (lower(r.label) like '%' || q || '%' or lower(c.label) like '%' || q || '%' or lower(coalesce(pr.display_label, '')) like '%' || q || '%'
              or exists (select 1 from unnest(r.aliases || r.display_labels) a where lower(a) like '%' || q || '%'))))
      and (sk = '' or (signed_in or private.profile_is_public(p.id)) and exists (select 1 from unnest(p.skills) s where lower(s) like '%' || sk || '%'))
    order by p.display_name, p.handle
    limit 500) x), '[]'::jsonb);
end $$;

revoke execute on function private.profile_skills_ok(text[]) from public, anon, authenticated;
grant execute on function private.profile_skills_ok(text[]) to authenticated, service_role;
revoke execute on function public.save_profile_skills(uuid, text[]) from public, anon;
grant execute on function public.save_profile_skills(uuid, text[]) to authenticated, service_role;
revoke execute on function public.find_members(text, text, text, text, boolean, uuid, text) from public;
grant execute on function public.find_members(text, text, text, text, boolean, uuid, text) to anon, authenticated;
