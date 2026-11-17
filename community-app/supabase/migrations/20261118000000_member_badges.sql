-- File 68: Badges (Joey, Nov 17: "Build badges"). Badges are for things a member has done, not for score levels: the
-- SparkScore is private and can go down, a badge stays once earned. Each badge is private to its member until they pin
-- it; pinned badges show on their public profile. A module ('badges'), off to start.
--
-- The badges, each earned the first time it happens (earned_at is when it happened, so members who were already here get
-- theirs back-dated when this file runs):
--   profile_ready          a photo, a bio, a role and a place on the profile
--   first_post             a first post
--   ten_comments           10 comments on other members' posts
--   first_connection       a first accepted connection                    (Connections)
--   first_project          a first project started                        (Projects and Member projects)
--   joined_crew            joined someone else's project team              (Projects)
--   first_challenge_entry  a first Challenge entry                         (Challenges)
--   first_event            went to a first event: said "going", and it has started (Events)
-- A badge whose feature is switched off in Admin isn't shown (it stays earned). Demo people and AI accounts never get
-- badges, and nothing they do counts toward anyone's (their posts, connections, projects or events). Hidden or trashed
-- posts, comments, projects and Challenge entries don't earn a badge; a badge already earned stays if they go later.
-- Deleting an account forgets its badges.
-- Needs file 66 (private.counts_as_person); it stops with a message if 66 is missing. To undo both, undo 68 before 66. Undo: supabase/rollbacks/20261118000000_member_badges.down.sql

do $$ begin
  if to_regprocedure('private.counts_as_person(uuid)') is null then
    raise exception 'Run file 66 (the member score) first.';
  end if;
end $$;

insert into public.community_modules (id, enabled) values ('badges', false) on conflict (id) do nothing;

create table if not exists public.member_badges (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  badge text not null check (badge in ('profile_ready', 'first_post', 'ten_comments', 'first_connection', 'first_project',
    'joined_crew', 'first_challenge_entry', 'first_event')),
  earned_at timestamptz not null,
  pinned boolean not null default false,
  primary key (profile_id, badge)
);
create index if not exists member_badges_pinned on public.member_badges (profile_id) where pinned;
alter table public.member_badges enable row level security;
-- Only the functions below read or change badges.
revoke all on public.member_badges from public, anon, authenticated;
grant all on public.member_badges to service_role;

-- Whether a badge's feature is switched on, so the badge shows.
create or replace function private.badge_shown(badge text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case badge
    when 'first_connection' then private.module_on('connections')
    when 'first_project' then private.module_on('projects') and private.module_on('member_projects')
    when 'joined_crew' then private.module_on('projects')
    when 'first_challenge_entry' then private.module_on('challenges')
    when 'first_event' then private.module_on('events')
    else true end
$$;

-- Gives a member every badge they have earned and don't have yet. Earned badges are never taken away here.
create or replace function private.award_badges(who uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profiles;
begin
  if not private.counts_as_person(who) then return; end if;
  select * into p from public.profiles x where x.id = who;
  insert into public.member_badges (profile_id, badge, earned_at)
  select who, b.badge, b.at from (
    select 'profile_ready' as badge,
      case when p.avatar is not null and jsonb_typeof(p.avatar) <> 'null' and btrim(coalesce(p.bio, '')) <> ''
        and exists (select 1 from public.profile_roles r where r.profile_id = who)
        and (btrim(coalesce(p.location, '')) <> '' or exists (select 1 from public.member_places m where m.profile_id = who))
      then now() end as at
    union all
    select 'first_post', (select min(x.created_at) from public.posts x
      where x.author_id = who and x.hidden_at is null and x.trashed_at is null)
    union all
    select 'ten_comments', (select c.created_at from public.comments c join public.posts x on x.id = c.post_id
      where c.author_id = who and x.author_id <> who and c.hidden_at is null and c.trashed_at is null
        and x.hidden_at is null and x.trashed_at is null and private.counts_as_person(x.author_id)
      order by c.created_at offset 9 limit 1)
    union all
    select 'first_connection', (select min(coalesce(c.responded_at, c.created_at)) from public.connections c
      where c.status = 'accepted' and who in (c.requester_id, c.addressee_id)
        and private.counts_as_person(case when c.requester_id = who then c.addressee_id else c.requester_id end))
    union all
    select 'first_project', (select min(x.created_at) from public.projects x
      where x.owner_id = who and x.kind = 'project' and x.hidden_at is null and x.trashed_at is null and not coalesce(x.is_demo, false))
    union all
    select 'joined_crew', (select min(m.joined_at) from public.project_members m join public.projects x on x.id = m.project_id
      where m.profile_id = who and x.owner_id is distinct from who and x.hidden_at is null and x.trashed_at is null
        and not coalesce(x.is_demo, false))
    union all
    select 'first_challenge_entry', (select min(e.created_at) from public.challenge_entries e where e.entrant_id = who and not e.hidden)
    union all
    select 'first_event', (select min(e.starts_at) from public.event_rsvps r join public.events e on e.id = r.event_id
      where r.profile_id = who and r.status = 'going' and e.starts_at <= now() and e.trashed_at is null
        and not coalesce(e.is_demo, false))
  ) b
  where b.at is not null
  on conflict (profile_id, badge) do nothing;
end $$;

-- The signed-in member's badges: every badge whose feature is on, in order, with when it was earned (null: not yet) and
-- whether it's pinned. Gives any newly earned ones first. Null while the module is off, and for demo and AI accounts.
create or replace function public.my_badges() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'permission denied for function my_badges'; end if;
  if not private.module_on('badges') or not private.counts_as_person(me) then return null; end if;
  perform private.award_badges(me);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', d.badge, 'earnedAt', b.earned_at, 'pinned', coalesce(b.pinned, false)) order by d.n), '[]'::jsonb)
    from unnest(array['profile_ready', 'first_post', 'ten_comments', 'first_connection', 'first_project', 'joined_crew',
      'first_challenge_entry', 'first_event']) with ordinality as d(badge, n)
    left join public.member_badges b on b.profile_id = me and b.badge = d.badge
    where private.badge_shown(d.badge)
  );
end $$;

-- Pins or unpins one of the signed-in member's earned badges. False when they haven't earned it.
create or replace function public.pin_my_badge(badge text, pin boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'permission denied for function pin_my_badge'; end if;
  if not private.module_on('badges') then return false; end if;
  update public.member_badges b set pinned = coalesce(pin, false) where b.profile_id = me and b.badge = pin_my_badge.badge;
  return found;
end $$;

-- The badges a member has pinned, for their profile. They're part of the full profile, so they follow the member's "Who
-- can see my profile" setting: signed-in members see them, visitors only when the profile is public (Code check M1).
-- Empty while the module is off.
create or replace function public.member_pinned_badges(member uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.badge, 'earnedAt', b.earned_at) order by array_position(array['profile_ready',
      'first_post', 'ten_comments', 'first_connection', 'first_project', 'joined_crew', 'first_challenge_entry', 'first_event'], b.badge)), '[]'::jsonb)
  from public.member_badges b
  where b.profile_id = member and b.pinned and private.module_on('badges') and private.counts_as_person(member)
    and private.sees_full_profile(member) and private.profile_shown(member) and private.badge_shown(b.badge)
$$;

-- Deleting an account forgets its badges, as every module with personal data does.
create or replace function private.forget_member_badges() returns trigger
language plpgsql security definer set search_path = '' as $$
begin delete from public.member_badges where profile_id = new.id; return new; end $$;
drop trigger if exists forget_member_badges on public.profiles;
create trigger forget_member_badges after update of deleted_at on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.forget_member_badges();

revoke execute on function private.badge_shown(text), private.award_badges(uuid), private.forget_member_badges() from public, anon, authenticated;
revoke execute on function public.my_badges(), public.pin_my_badge(text, boolean) from public, anon;
grant execute on function public.my_badges(), public.pin_my_badge(text, boolean) to authenticated;
revoke execute on function public.member_pinned_badges(uuid) from public;
grant execute on function public.member_pinned_badges(uuid) to anon, authenticated;

-- Members who were already here get the badges they've earned, dated when they earned them.
do $$ begin perform private.award_badges(p.id) from public.profiles p where private.counts_as_person(p.id); end $$;
