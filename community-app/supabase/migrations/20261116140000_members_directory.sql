-- Members page (Joey's mockup, 2026-11-16, his yes to every default): what the new directory needs.
--   1. Availability on each profile: Available for work, Open to collaborate or Not available (unset until chosen).
--   2. A verified check that only staff (moderators and the Super Admin) give or take away, audit-logged. It lives in
--      its own table, so a member can never set it on their own profile.
--   3. Bookmarks: a private list of members each member saves. Only its owner reads it.
--   4. Member Spotlight: members staff pick, each with a short line, shown in turn on the Members page.
--   5. The stats row hides any count below a number the Super Admin sets (50 to start), so a small launch doesn't
--      look empty; community_stats() now also counts states, countries and events.
--   6. Member cards carry the verified check, and for people who may see the full profile, availability, skills and
--      how active the member has been in the last 30 days (posts and comments), for "Most active" sorting.
-- Rollback: supabase/rollbacks/20261116140000_members_directory.down.sql

alter table public.profiles add column availability text check (availability in ('available', 'open', 'unavailable'));

create table public.member_verifications (
  member_id uuid primary key references public.profiles (id) on delete cascade,
  verified_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz not null default now()
);
alter table public.member_verifications enable row level security;
create policy "anyone sees who is verified" on public.member_verifications for select using (true);
grant select on public.member_verifications to anon, authenticated;
grant select, insert, update, delete on public.member_verifications to service_role;

create table public.member_bookmarks (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  member_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, member_id),
  check (owner_id <> member_id)
);
alter table public.member_bookmarks enable row level security;
create policy "members see their own saved members" on public.member_bookmarks for select using (owner_id = auth.uid());
grant select on public.member_bookmarks to authenticated;
grant select, insert, update, delete on public.member_bookmarks to service_role;

create table public.member_spotlights (
  member_id uuid primary key references public.profiles (id) on delete cascade,
  blurb text not null default '' check (char_length(blurb) <= 200),
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.member_spotlights enable row level security;
create policy "members see the spotlight" on public.member_spotlights for select using (auth.uid() is not null);
grant select on public.member_spotlights to authenticated;
grant select, insert, update, delete on public.member_spotlights to service_role;

create table public.directory_settings (
  id boolean primary key default true check (id),
  stats_min int not null default 50 check (stats_min between 0 and 1000000),
  updated_at timestamptz not null default now()
);
insert into public.directory_settings (id) values (true);
alter table public.directory_settings enable row level security;
create policy "anyone reads the directory settings" on public.directory_settings for select using (true);
grant select on public.directory_settings to anon, authenticated;
grant select, insert, update, delete on public.directory_settings to service_role;

create function public.save_my_availability(availability text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_member(auth.uid()) then raise exception 'Sign in to set your availability.'; end if;
  if save_my_availability.availability is not null and save_my_availability.availability not in ('available', 'open', 'unavailable') then
    raise exception 'Choose Available for work, Open to collaborate or Not available.';
  end if;
  update public.profiles set availability = save_my_availability.availability where id = auth.uid();
end $$;

create function public.set_member_verified(member uuid, verified boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  if not private.can_moderate() then raise exception 'Only the team can verify members.'; end if;
  select p.display_name into who from public.profiles p where p.id = member and p.deleted_at is null and not p.is_ai;
  if who is null then raise exception 'That member isn''t here.'; end if;
  if verified then
    insert into public.member_verifications (member_id, verified_by) values (member, auth.uid()) on conflict (member_id) do nothing;
  else
    delete from public.member_verifications where member_id = member;
  end if;
  perform private.write_audit_about('site', case when verified then 'Verified ' else 'Removed the verified check from ' end || who, 'member', member::text);
end $$;

create function public.toggle_member_bookmark(member uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_member(auth.uid()) then raise exception 'Sign in to save members.'; end if;
  if member = auth.uid() then raise exception 'You can''t save yourself.'; end if;
  if not exists (select 1 from public.profiles p where p.id = member and p.deleted_at is null) then raise exception 'That member isn''t here.'; end if;
  delete from public.member_bookmarks b where b.owner_id = auth.uid() and b.member_id = member;
  if found then return false; end if;
  if (select count(*) from public.member_bookmarks b where b.owner_id = auth.uid()) >= 500 then raise exception 'You can save up to 500 members.'; end if;
  insert into public.member_bookmarks (owner_id, member_id) values (auth.uid(), member);
  return true;
end $$;

create function public.save_member_spotlight(member uuid, blurb text) returns void
language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  if not private.can_moderate() then raise exception 'Only the team can choose the spotlight.'; end if;
  select p.display_name into who from public.profiles p where p.id = member and p.deleted_at is null and not p.is_ai;
  if who is null then raise exception 'That member isn''t here.'; end if;
  if char_length(btrim(coalesce(blurb, ''))) > 200 then raise exception 'Keep the line under 200 characters.'; end if;
  insert into public.member_spotlights (member_id, blurb, added_by) values (member, btrim(coalesce(blurb, '')), auth.uid())
    on conflict (member_id) do update set blurb = excluded.blurb;
  perform private.write_audit_about('site', 'Put ' || who || ' in the Member Spotlight', 'member', member::text);
end $$;

create function public.remove_member_spotlight(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_moderate() then raise exception 'Only the team can choose the spotlight.'; end if;
  delete from public.member_spotlights where member_id = member;
  if found then perform private.write_audit_about('site', 'Took a member out of the Member Spotlight', 'member', member::text); end if;
end $$;

create function public.save_directory_settings(stats_min int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can change this.'; end if;
  if save_directory_settings.stats_min is null or save_directory_settings.stats_min not between 0 and 1000000 then raise exception 'Choose a number from 0 up.'; end if;
  update public.directory_settings set stats_min = save_directory_settings.stats_min, updated_at = now() where id;
end $$;

revoke execute on function public.save_my_availability(text), public.set_member_verified(uuid, boolean), public.toggle_member_bookmark(uuid),
  public.save_member_spotlight(uuid, text), public.remove_member_spotlight(uuid), public.save_directory_settings(int) from public, anon;
grant execute on function public.save_my_availability(text), public.set_member_verified(uuid, boolean), public.toggle_member_bookmark(uuid),
  public.save_member_spotlight(uuid, text), public.remove_member_spotlight(uuid), public.save_directory_settings(int) to authenticated;

-- Where a location points: a US state ("Elizabeth, NJ") or, after a comma, a country ("Toronto, Canada").
create function private.location_place(location text) returns table (state text, country text)
language sql immutable set search_path = '' as $$
  with last as (select upper(btrim(regexp_replace(coalesce(location, ''), '^.*,', ''))) as part, position(',' in coalesce(location, '')) > 0 as has_comma)
  select case when part in ('AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','PR') then part end,
         case when part in ('AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','PR','USA','US','UNITED STATES') then 'US'
              when has_comma and part <> '' then part end
  from last
$$;

create or replace function public.community_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  with people as (
    select p.location from public.profiles p where p.deleted_at is null and p.trashed_at is null and not coalesce(p.is_ai, false)
  ), places as (select l.state, l.country from people, lateral private.location_place(people.location) l)
  select jsonb_build_object(
    'members', (select count(*) from people),
    'projects', (select count(*) from public.projects x where x.trashed_at is null),
    'upcomingEvents', (select count(*) from public.events e where e.trashed_at is null and e.status = 'scheduled' and e.starts_at >= now()),
    'events', (select count(*) from public.events e where e.trashed_at is null and e.status <> 'cancelled'),
    'states', (select count(distinct state) from places),
    'countries', (select count(distinct country) from places),
    'statsMin', (select s.stats_min from public.directory_settings s where s.id)
  )
$$;

create or replace function private.member_card(p public.profiles) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar,
      'platform_role', p.platform_role, 'is_ai', p.is_ai, 'ai_tag', p.ai_tag,
      'verified', exists (select 1 from public.member_verifications v where v.member_id = p.id),
      'profile_roles', coalesce((select jsonb_agg(jsonb_build_object('role_id', pr.role_id, 'rank', pr.rank, 'display_label', pr.display_label) order by pr.rank)
        from public.profile_roles pr where pr.profile_id = p.id), '[]'))
    || case when private.sees_full_profile(p.id) then jsonb_build_object('location', p.location, 'pronouns', p.pronouns,
         'open_to_collaborate', p.open_to_collaborate, 'created_at', p.created_at, 'availability', p.availability, 'skills', to_jsonb(coalesce(p.skills, '{}')),
         'active_score', (select count(*) from public.posts x where x.author_id = p.id and x.created_at > now() - interval '30 days')
           + (select count(*) from public.comments c where c.author_id = p.id and c.created_at > now() - interval '30 days')) else '{}'::jsonb end
$$;
