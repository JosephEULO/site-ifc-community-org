-- Demo Content (Joey, 2026-11-16, option 2): sample people, projects, Spaces, events and casting calls from his mockups.
--   1. A module switch, Admin > Modules > Demo content, off to start. Off hides every demo row from everyone at once
--      (a restrictive rule on each table), and the member directory leaves demo people out.
--   2. Demo people are AI accounts like the custom guides: nobody can sign in as them, they have no powers, and an AI
--      writes their replies when members message them (through the guide chat, on the AI key and its monthly limit, so
--      they stay quiet until the AI guide is switched on). Their cards carry no AI tag, but every chat with one says
--      that the replies are written by AI. While the module is on, members can always write to them.
--   3. Demo rows count in the stats only where demo_settings.count_in_stats is on: on preview and staging, never on the
--      live site (Joey: demo accounts stay out of public counts there).
--   4. remove_demo_content() (Super Admin): deletes every demo account, project, Space, event and casting call, with
--      every chat, RSVP, application, post and saved member that touches them, and switches the module off. Real
--      members and their content are never touched.
-- This file only builds the switch; it adds no demo rows. The demo itself is in the paste-in file 12 (seed part).
-- Rollback: supabase/rollbacks/20261116160000_demo_content.down.sql

insert into public.community_modules (id, enabled) values ('demo_content', false) on conflict (id) do nothing;

create table public.demo_settings (
  id boolean primary key default true check (id),
  count_in_stats boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.demo_settings (id) values (true);
alter table public.demo_settings enable row level security;
create policy "anyone reads the demo settings" on public.demo_settings for select using (true);
grant select on public.demo_settings to anon, authenticated;
grant select, insert, update, delete on public.demo_settings to service_role;

create function private.demo_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.community_modules m where m.id = 'demo_content'), false)
$$;
create function private.demo_counts() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.demo_on() and coalesce((select s.count_in_stats from public.demo_settings s where s.id), false)
$$;

alter table public.profiles add column is_demo boolean not null default false;
alter table public.projects add column is_demo boolean not null default false;
alter table public.spaces add column is_demo boolean not null default false;
alter table public.events add column is_demo boolean not null default false;
alter table public.casting_calls add column is_demo boolean not null default false;
grant select (is_demo) on public.profiles to anon;

-- Only the demo file (run by the database owner) marks a row as demo; the app can't make or unmake one.
-- Not security definer: from_app_user() reads who is calling, which a definer function would hide.
create function private.keep_demo_flag() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if tg_op = 'INSERT' and new.is_demo then raise exception 'That can''t be marked as demo.'; end if;
  if tg_op = 'UPDATE' and new.is_demo is distinct from old.is_demo then raise exception 'That can''t be changed.'; end if;
  return new;
end $$;
create trigger keep_demo_flag before insert or update on public.profiles for each row execute function private.keep_demo_flag();
create trigger keep_demo_flag before insert or update on public.projects for each row execute function private.keep_demo_flag();
create trigger keep_demo_flag before insert or update on public.spaces for each row execute function private.keep_demo_flag();
create trigger keep_demo_flag before insert or update on public.events for each row execute function private.keep_demo_flag();
create trigger keep_demo_flag before insert or update on public.casting_calls for each row execute function private.keep_demo_flag();

create policy "demo rows only while demo content is on" on public.profiles as restrictive for select using (not is_demo or private.demo_on());
create policy "demo rows only while demo content is on" on public.projects as restrictive for select using (not is_demo or private.demo_on());
create policy "demo rows only while demo content is on" on public.spaces as restrictive for select using (not is_demo or private.demo_on());
create policy "demo rows only while demo content is on" on public.events as restrictive for select using (not is_demo or private.demo_on());
create policy "demo rows only while demo content is on" on public.casting_calls as restrictive for select using (not is_demo or private.demo_on());

-- Members can write to a demo person while demo content is on, even before the AI guide is switched on.
create or replace function private.guide_chat_open(guide_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.guides g where g.profile_id = guide_profile and g.chat_on
    and (private.guide_is_live(g.id) or (private.demo_on() and exists (select 1 from public.profiles p where p.id = g.profile_id and p.is_demo))))
$$;

-- A demo person's guide runs only while demo content is on: switching the module off stops any reply still waiting.
create function private.demo_guides_follow_module() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id = 'demo_content' and new.enabled is distinct from old.enabled then
    update public.guides g set guide_on = new.enabled, updated_at = now()
      where exists (select 1 from public.profiles p where p.id = g.profile_id and p.is_demo);
  end if;
  return new;
end $$;
create trigger demo_guides_follow_module after update on public.community_modules for each row execute function private.demo_guides_follow_module();

-- The AI writing a demo person's replies is told it plays a sample profile (the guide-chat function reads 'demo').
create or replace function private.guide_job_context(j public.guide_jobs) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g public.guides; s public.guide_settings; gp public.profiles; conv uuid;
begin
  select * into g from public.guides x where x.id = j.guide_id;
  select * into s from public.guide_settings;
  select * into gp from public.profiles p where p.id = g.profile_id;
  conv := nullif(j.data->>'conversationId', '')::uuid;
  return jsonb_build_object(
    'jobId', j.id, 'kind', j.kind, 'guideId', g.id,
    'member', case when j.target_profile_id is not null then private.guide_member_facts(j.target_profile_id) end,
    'other', case when j.other_profile_id is not null then private.guide_member_facts(j.other_profile_id) end,
    'people', coalesce((select jsonb_agg(private.guide_member_facts(x::uuid)) from jsonb_array_elements_text(coalesce(j.data->'peopleIds', '[]')) x), '[]'),
    'mentionHandles', coalesce((select jsonb_agg(p.handle::text) from jsonb_array_elements_text(coalesce(j.data->'mentionIds', '[]')) x
      join public.profiles p on p.id = x::uuid where private.guide_may_tag(p.id, g.id)), '[]'),
    'space', (select jsonb_build_object('name', sp.name, 'path', '/spaces/' || sp.slug, 'about', left(coalesce(sp.tagline, ''), 200))
      from public.spaces sp where sp.id = j.space_id and private.guide_acts_in(g.id, sp.id)),
    'spaces', coalesce(j.data->'spaces', '[]'),
    'milestone', j.data->'milestone', 'years', j.data->'years', 'filmTitle', j.data->'filmTitle', 'path', j.data->'path',
    'daysAway', j.data->'daysAway', 'note', j.data->'note',
    -- The post or comment being answered, only from a Space this guide acts in.
    'post', (select jsonb_build_object('title', p.title, 'body', left(p.body, 2000), 'authorFirstName', split_part(btrim(a.display_name), ' ', 1))
      from public.posts p join public.profiles a on a.id = p.author_id
      where p.id = j.post_id and p.space_id is not null and private.guide_acts_in(g.id, p.space_id)),
    'comment', (select jsonb_build_object('body', left(c.body, 1000), 'authorFirstName', split_part(btrim(a.display_name), ' ', 1))
      from public.comments c join public.profiles a on a.id = c.author_id join public.posts p on p.id = c.post_id
      where c.id = j.comment_id and private.guide_acts_in(g.id, p.space_id)),
    -- A chat: the last 12 messages between this member and this guide, oldest first.
    'chat', case when j.kind = 'chat' then coalesce((select jsonb_agg(jsonb_build_object('from', case when d.sender_id = g.profile_id then 'guide' else 'member' end,
        'body', left(d.body, 2000)) order by d.created_at) from (
      select d.* from public.direct_messages d join public.conversations c on c.id = d.conversation_id
      where d.conversation_id = conv and d.hidden_at is null
        and c.pair_key = least(g.profile_id::text, j.target_profile_id::text) || ':' || greatest(g.profile_id::text, j.target_profile_id::text)
      order by d.created_at desc limit 12) d), '[]'::jsonb) end,
    'guideName', gp.display_name, 'guideHandle', gp.handle::text, 'demo', gp.is_demo,
    'instructions', g.instructions, 'tonePreset', g.tone_preset, 'personality', g.personality,
    'provider', g.provider,
    'model', case when g.provider is not null then coalesce(g.model, (select case g.provider when 'openai' then a.openai_model when 'gemini' then a.gemini_model
      else a.anthropic_model end from public.ai_settings a)) end,
    'siteUrl', s.site_url);
end $$;

-- Chats with demo people leave the Messages list while demo content is off.
create or replace function public.my_conversations(include_archived boolean default false) returns table (
  conversation_id uuid, member jsonb, last_body text, last_sender uuid, last_message_at timestamptz, unread int, archived boolean, can_reply boolean)
language sql stable security definer set search_path = '' as $$
  select c.id,
    jsonb_build_object('id', p.id, 'handle', p.handle, 'displayName', p.display_name, 'avatar', p.avatar, 'isAi', p.is_ai, 'aiTag', p.ai_tag, 'isDemo', p.is_demo),
    (select d.body from public.direct_messages d where d.conversation_id = c.id and d.hidden_at is null order by d.created_at desc limit 1),
    (select d.sender_id from public.direct_messages d where d.conversation_id = c.id and d.hidden_at is null order by d.created_at desc limit 1),
    c.last_message_at,
    (select count(*)::int from public.direct_messages d where d.conversation_id = c.id and d.hidden_at is null and d.sender_id is distinct from auth.uid()
       and (mine.last_read_at is null or d.created_at > mine.last_read_at)),
    mine.hidden_at is not null,
    case when p.is_ai then private.guide_chat_open(p.id) and not private.blocked_between(auth.uid(), p.id) else private.can_message(auth.uid(), p.id) end
  from public.conversation_members mine
  join public.conversations c on c.id = mine.conversation_id
  join public.conversation_members other on other.conversation_id = c.id and other.profile_id <> mine.profile_id
  join public.profiles p on p.id = other.profile_id
  where mine.profile_id = auth.uid() and (include_archived or mine.hidden_at is null)
    and p.trashed_at is null and (not p.is_demo or private.demo_on()) and not private.blocked_between(auth.uid(), p.id)
  order by c.last_message_at desc
  limit 200
$$;

-- Demo people may be members (never moderators) of demo Spaces, so those Spaces show who is in them.
create or replace function private.refuse_ai_space_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_ai_account(new.profile_id) and not (tg_table_name = 'space_members'
      and exists (select 1 from public.profiles p where p.id = new.profile_id and p.is_demo)
      and exists (select 1 from public.spaces s where s.id = new.space_id and s.is_demo)) then
    raise exception 'AI accounts don''t join or moderate Spaces.';
  end if;
  return new;
end $$;

-- A demo person's profile page: there while demo content is on, and it says it's an AI account (with no tag).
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
  select * into p from public.profiles x where x.handle operator(extensions.=) current_handle::extensions.citext and x.deleted_at is null and x.trashed_at is null
    and (not x.is_demo or private.demo_on());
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
        'handle_changed_at', p.handle_changed_at, 'created_at', p.created_at, 'is_ai', p.is_ai, 'ai_tag', p.ai_tag, 'is_demo', p.is_demo)
      else card end);
end $$;

-- The directory: demo people while it's on (they are AI accounts, which the directory otherwise leaves out).
create or replace function public.find_members(role text default null, category text default null, department text default null,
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
    where p.deleted_at is null and p.trashed_at is null and (not p.is_ai or p.is_demo) and (not p.is_demo or private.demo_on())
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

-- Member cards say which are demo people.
create or replace function private.member_card(p public.profiles) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar,
      'platform_role', p.platform_role, 'is_ai', p.is_ai, 'ai_tag', p.ai_tag, 'is_demo', p.is_demo,
      'verified', exists (select 1 from public.member_verifications v where v.member_id = p.id),
      'profile_roles', coalesce((select jsonb_agg(jsonb_build_object('role_id', pr.role_id, 'rank', pr.rank, 'display_label', pr.display_label) order by pr.rank)
        from public.profile_roles pr where pr.profile_id = p.id), '[]'))
    || case when private.sees_full_profile(p.id) then jsonb_build_object('location', p.location, 'pronouns', p.pronouns,
         'open_to_collaborate', p.open_to_collaborate, 'created_at', p.created_at, 'availability', p.availability, 'skills', to_jsonb(coalesce(p.skills, '{}')),
         'active_score', (select count(*) from public.posts x where x.author_id = p.id and x.created_at > now() - interval '30 days')
           + (select count(*) from public.comments c where c.author_id = p.id and c.created_at > now() - interval '30 days')) else '{}'::jsonb end
$$;

-- Counts: demo rows only where they count (preview and staging).
create or replace function public.community_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  with people as (
    select p.location from public.profiles p where p.deleted_at is null and p.trashed_at is null
      and (not coalesce(p.is_ai, false) or p.is_demo) and (not p.is_demo or private.demo_counts())
  ), places as (select l.state, l.country from people, lateral private.location_place(people.location) l)
  select jsonb_build_object(
    'members', (select count(*) from people),
    'projects', (select count(*) from public.projects x where x.trashed_at is null and (not x.is_demo or private.demo_counts())),
    'upcomingEvents', (select count(*) from public.events e where e.trashed_at is null and e.status = 'scheduled' and e.starts_at >= now() and (not e.is_demo or private.demo_counts())),
    'events', (select count(*) from public.events e where e.trashed_at is null and e.status <> 'cancelled' and (not e.is_demo or private.demo_counts())),
    'states', (select count(distinct state) from places),
    'countries', (select count(distinct country) from places),
    'statsMin', (select s.stats_min from public.directory_settings s where s.id)
  )
$$;

create function public.remove_demo_content() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare people uuid[]; n_people int; n_projects int; n_spaces int; n_events int; n_calls int;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can remove demo content.'; end if;
  select coalesce(array_agg(p.id), '{}') into people from public.profiles p where p.is_demo;
  n_people := cardinality(people);
  -- Chats with demo people go first, whole conversations included.
  delete from public.conversations c where exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.profile_id = any (people));
  delete from public.casting_calls where is_demo or created_by = any (people);
  get diagnostics n_calls = row_count;
  delete from public.events where is_demo;
  get diagnostics n_events = row_count;
  delete from public.projects where is_demo;
  get diagnostics n_projects = row_count;
  delete from public.spaces where is_demo;
  get diagnostics n_spaces = row_count;
  delete from auth.users where id = any (people);
  update public.community_modules set enabled = false, updated_at = now() where id = 'demo_content';
  perform private.write_audit('module', 'Removed demo content', n_people || ' people, ' || n_projects || ' projects, ' || n_spaces || ' Spaces, ' || n_events || ' events, ' || n_calls || ' casting calls');
  return jsonb_build_object('people', n_people, 'projects', n_projects, 'spaces', n_spaces, 'events', n_events, 'castingCalls', n_calls);
end $$;
revoke execute on function public.remove_demo_content() from public, anon;
grant execute on function public.remove_demo_content() to authenticated;
