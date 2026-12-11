-- Undo custom guides (20261113160000_custom_guides). Back to milestone 9b's one guide: its settings move back into
-- guide_settings and its Spaces into guide_spaces. Every other guide account goes, with its posts, comments and chats.
-- Chats members started with a guide go too (milestone 9b's guide couldn't be messaged); the guide log keeps its other
-- lines. Audit log lines stay.

drop trigger if exists forget_guide_chats on public.profiles;
drop function if exists private.forget_guide_chats();
drop function if exists public.my_guide_chats();
drop function if exists public.guide_chat_send(uuid, text);
drop function if exists public.guide_chat_status(uuid);
drop function if exists public.guide_profile(text);
drop function if exists private.guide_chats_today(uuid);
drop function if exists private.guide_chat_open(uuid);
drop function if exists public.guide_log_lines(int);
drop function if exists public.save_guide(uuid, jsonb);
drop function if exists private.apply_guide_patch(uuid, jsonb);
drop function if exists public.guides_admin();
drop function if exists private.guide_json(public.guides);
drop function if exists public.record_ai_usage(text, int, int, text);
drop function if exists public.guide_claim_chat(bigint, uuid);
drop function if exists private.guide_job_context(public.guide_jobs);
drop function if exists private.guide_send_dm(uuid, uuid, text);
drop function if exists private.claims_to_be_human(text);
drop function if exists private.community_guide_for(uuid);
drop function if exists private.guide_home_space(uuid, uuid);
drop function if exists private.guide_may_message(uuid, uuid);
drop function if exists private.guide_may_tag(uuid, uuid);

-- Chats with guides, and the new kinds of work.
delete from public.conversations c where exists (select 1 from public.conversation_members m join public.guides g on g.profile_id = m.profile_id
  where m.conversation_id = c.id and (not g.is_default or exists (select 1 from public.direct_messages d where d.conversation_id = c.id and d.sender_id <> g.profile_id)));
delete from public.guide_jobs where kind in ('quiet', 'space_welcome', 'chat') or guide_id <> (select id from public.guides where is_default);
delete from public.guide_log where action = 'chat' or guide_id <> (select id from public.guides where is_default);

-- The default guide's settings go back into guide_settings.
alter table public.guide_settings
  drop column chat_daily_limit, drop column chat_retention_days,
  add column tone text not null default 'Warm, encouraging and brief. Never pushy.' check (char_length(tone) between 1 and 300),
  add column welcome_on boolean not null default true,
  add column introductions_on boolean not null default true,
  add column starters_on boolean not null default true,
  add column nudges_on boolean not null default true,
  add column milestones_on boolean not null default true,
  add column replies_on boolean not null default true,
  add column nudge_after_hours int not null default 24 check (nudge_after_hours between 1 and 168),
  add column introductions_per_week int not null default 5 check (introductions_per_week between 0 and 100),
  add column starters_per_week int not null default 3 check (starters_per_week between 0 and 21),
  add column welcome_email_on boolean not null default true,
  add column checkin_email_on boolean not null default true,
  add column checkin_after_days int not null default 30 check (checkin_after_days between 7 and 365);
update public.guide_settings s set
  tone = coalesce(nullif(left(btrim(g.personality), 300), ''), s.tone), welcome_on = g.welcome_on, introductions_on = g.introductions_on,
  starters_on = g.starters_on, nudges_on = g.nudges_on, milestones_on = g.milestones_on, replies_on = g.replies_on,
  nudge_after_hours = g.nudge_after_hours, introductions_per_week = g.introductions_per_week, starters_per_week = g.starters_per_week,
  welcome_email_on = g.welcome_email_on, checkin_email_on = g.checkin_email_on, checkin_after_days = g.checkin_after_days,
  guide_on = s.guide_on and g.guide_on and g.scope <> 'draft'
  from public.guides g where g.is_default;

create table public.guide_spaces (
  space_id uuid primary key references public.spaces (id) on delete cascade,
  added_at timestamptz not null default now()
);
insert into public.guide_spaces (space_id) select a.space_id from public.guide_assignments a join public.guides g on g.id = a.guide_id where g.is_default;
alter table public.guide_spaces enable row level security;
create policy "members see where the guide is active" on public.guide_spaces for select using (auth.uid() is not null and private.can_see_space(space_id));
revoke all on public.guide_spaces from anon, authenticated, service_role;
grant select on public.guide_spaces to authenticated;
grant all on public.guide_spaces to service_role;

-- Milestone 9b's functions, as they were (pricing as the API keys change left it; conversations as milestone 9 left them).
create or replace function private.guide_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select g.guide_profile_id from public.guide_settings g
$$;

create or replace function private.is_guide_space(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.guide_spaces g join public.spaces s on s.id = g.space_id
    where g.space_id = space and s.trashed_at is null and s.kind <> 'lab')
$$;

create or replace function private.guide_may_tag(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.guide_can_consider(target) and coalesce((
    select s.guide_mention and case s.who_can_tag
      when 'everyone' then true
      when 'nobody' then false
      else exists (select 1 from public.space_members m join public.guide_spaces g on g.space_id = m.space_id
        join public.spaces sp on sp.id = m.space_id where m.profile_id = target and sp.kind <> 'lounge')
    end from public.account_settings s where s.profile_id = target), false)
$$;

create or replace function private.guide_may_message(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.guide_can_consider(target) and not private.blocked_between(target, private.guide_id()) and coalesce((
    select s.guide_message and case s.who_can_message
      when 'everyone' then true
      when 'nobody' then false
      else exists (select 1 from public.space_members m join public.guide_spaces g on g.space_id = m.space_id where m.profile_id = target)
    end from public.account_settings s where s.profile_id = target), false)
$$;

create or replace function private.guide_home_space(who uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.space_id from public.space_members m join public.guide_spaces g on g.space_id = m.space_id join public.spaces s on s.id = m.space_id
      where m.profile_id = who and s.kind = 'group' and s.trashed_at is null order by m.joined_at desc limit 1),
    (select g.space_id from public.guide_spaces g join public.spaces s on s.id = g.space_id where s.kind = 'lounge'))
$$;

create or replace function private.guide_job_category(kind text) returns text
language sql immutable set search_path = '' as $$
  select case when kind = 'introduction' then 'message' when kind like '%_email' then 'email' else 'post' end
$$;

create or replace function private.guide_job_problem(j public.guide_jobs) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  g public.guide_settings;
  cat text := private.guide_job_category(j.kind);
  today timestamptz := date_trunc('day', now());
  who uuid;
begin
  select * into g from public.guide_settings;
  if not g.guide_on then return 'wait:off'; end if;
  if (j.kind = 'welcome' and not g.welcome_on) or (j.kind = 'introduction' and not g.introductions_on)
     or (j.kind = 'starter' and not g.starters_on) or (j.kind = 'nudge' and not g.nudges_on)
     or (j.kind = 'milestone' and not g.milestones_on) or (j.kind = 'reply' and not g.replies_on)
     or (cat = 'email' and not g.emails_on) or (j.kind = 'welcome_email' and not g.welcome_email_on)
     or (j.kind = 'checkin_email' and not g.checkin_email_on) then
    return 'wait:behaviour_off';
  end if;
  if private.ai_spend_this_month() >= g.monthly_spend_limit_usd then return 'wait:spend_limit'; end if;
  if cat = 'post' and (select count(*) from public.guide_log l where l.feature = 'guide' and l.action in ('post', 'comment') and l.at >= today) >= g.daily_post_cap then
    return 'wait:daily_post_cap';
  end if;
  if cat = 'message' and (select count(*) from public.guide_log l where l.feature = 'guide' and l.action = 'message' and l.at >= today) >= g.daily_message_cap then
    return 'wait:daily_message_cap';
  end if;
  if cat = 'email' and (select count(*) from public.guide_log l where l.feature = 'guide' and l.action = 'email' and l.at >= today) >= g.daily_email_cap then
    return 'wait:daily_email_cap';
  end if;
  -- Where it acts: only Spaces it is in, never the Lab.
  if cat = 'post' and (j.space_id is null or not private.is_guide_space(j.space_id)) then return 'skip:not_a_guide_space'; end if;
  if cat = 'message' then
    foreach who in array array[j.target_profile_id, j.other_profile_id] loop
      if who is null or not private.guide_may_message(who) or not coalesce((select s.guide_introduce from public.account_settings s where s.profile_id = who), false) then
        return 'skip:member_switch';
      end if;
      if (select count(*) from public.guide_log l where l.action = 'message' and l.target_profile_id = who and l.at > now() - interval '7 days') >= g.member_message_week_cap then
        return 'skip:member_message_cap';
      end if;
    end loop;
  end if;
  if cat = 'email' then
    if not private.guide_may_email(j.target_profile_id) then return 'skip:member_switch'; end if;
    if (select count(*) from public.guide_log l where l.action = 'email' and l.target_profile_id = j.target_profile_id and l.at > now() - interval '7 days') >= g.member_email_week_cap then
      return 'skip:member_email_week_cap';
    end if;
    if (select count(*) from public.guide_log l where l.action = 'email' and l.target_profile_id = j.target_profile_id and l.at > now() - interval '30 days') >= g.member_email_month_cap then
      return 'skip:member_email_month_cap';
    end if;
  end if;
  if j.kind in ('welcome', 'milestone') and j.target_profile_id is not null and not private.guide_may_tag(j.target_profile_id) then
    return 'skip:member_switch';
  end if;
  if j.post_id is not null and not exists (select 1 from public.posts p where p.id = j.post_id and p.hidden_at is null and p.trashed_at is null) then
    return 'skip:post_gone';
  end if;
  if j.kind = 'reply' and (select count(*) from public.comments c where c.post_id = j.post_id and c.author_id = g.guide_profile_id
      and c.created_at > now() - interval '1 day') >= 3 then
    return 'skip:enough_replies_today';
  end if;
  return null;
end $$;

create or replace function public.guide_plan_jobs() returns int
language plpgsql security definer set search_path = '' as $$
declare
  g public.guide_settings;
  n int := 0;
  r record;
  people uuid[];
  spaces_json jsonb;
  home uuid;
  lounge uuid := (select g2.space_id from public.guide_spaces g2 join public.spaces s on s.id = g2.space_id where s.kind = 'lounge');
  left_this_week int;
begin
  select * into g from public.guide_settings;
  if not g.guide_on then return 0; end if;

  -- Welcomes: new in the last week, set up (or an hour old), not welcomed yet.
  if g.welcome_on then
    for r in select p.id from public.profiles p
      where p.created_at > now() - interval '7 days' and (p.onboarding_finished_at is not null or p.created_at < now() - interval '1 hour')
        and private.guide_can_consider(p.id) and private.guide_may_tag(p.id)
        and not exists (select 1 from public.guide_jobs j where j.dedupe_key = 'welcome:' || p.id::text)
      order by p.created_at limit 50
    loop
      home := private.guide_home_space(r.id);
      continue when home is null;
      people := private.guide_people_like(r.id, 3);
      select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'path', '/spaces/' || s.slug)), '[]') into spaces_json from (
        select s.name, s.slug from public.spaces s
        where s.kind = 'group' and s.visibility in ('public', 'members') and s.trashed_at is null
          and not exists (select 1 from public.space_members m where m.space_id = s.id and m.profile_id = r.id)
        order by (select count(*) from public.space_members m where m.space_id = s.id) desc limit 2) s;
      if private.queue_guide_job('welcome', 'welcome:' || r.id::text, r.id, null, home, null, null,
          jsonb_build_object('mentionIds', to_jsonb(array[r.id] || people), 'peopleIds', to_jsonb(people), 'spaces', spaces_json)) then n := n + 1; end if;
    end loop;
  end if;

  -- Introductions: pairs who share a primary role or a shown city, both allow it, never introduced before.
  if g.introductions_on then
    left_this_week := g.introductions_per_week - (select count(*) from public.guide_jobs j where j.kind = 'introduction' and j.created_at > now() - interval '7 days');
    if left_this_week > 0 then
      for r in select a.id a_id, b.id b_id from public.profiles a join public.profiles b on b.id > a.id
        where private.guide_can_consider(a.id) and private.guide_can_consider(b.id)
          and coalesce((select s.guide_introduce from public.account_settings s where s.profile_id = a.id), false)
          and coalesce((select s.guide_introduce from public.account_settings s where s.profile_id = b.id), false)
          and private.guide_may_message(a.id) and private.guide_may_message(b.id)
          and not private.blocked_between(a.id, b.id)
          and b.id = any (private.guide_people_like(a.id, 20))
          and not exists (select 1 from public.guide_jobs j where j.dedupe_key = 'intro:' || a.id::text || ':' || b.id::text)
          and not exists (select 1 from public.guide_jobs j where j.kind = 'introduction' and j.created_at > now() - interval '30 days'
                          and (a.id in (j.target_profile_id, j.other_profile_id) or b.id in (j.target_profile_id, j.other_profile_id)))
        order by a.created_at desc limit left_this_week
      loop
        if private.queue_guide_job('introduction', 'intro:' || r.a_id::text || ':' || r.b_id::text, r.a_id, r.b_id, null, null, null, '{}'::jsonb) then
          n := n + 1;
        end if;
      end loop;
    end if;
  end if;

  -- Conversation starters: a few a week in each guide Space, never two within two days.
  if g.starters_on and g.starters_per_week > 0 then
    for r in select gs.space_id from public.guide_spaces gs where private.is_guide_space(gs.space_id)
      and (select count(*) from public.guide_jobs j where j.kind = 'starter' and j.space_id = gs.space_id and j.created_at > now() - interval '7 days') < g.starters_per_week
      and not exists (select 1 from public.guide_jobs j where j.kind = 'starter' and j.space_id = gs.space_id and j.created_at > now() - interval '2 days')
    loop
      if private.queue_guide_job('starter', 'starter:' || r.space_id::text || ':' || to_char(now(), 'YYYY-MM-DD'), null, null, r.space_id, null, null, '{}'::jsonb) then
        n := n + 1;
      end if;
    end loop;
  end if;

  -- Nudges: questions in guide Spaces with no answer after the set time; mention a few members who wrote about the same
  -- tags lately and allow tags.
  if g.nudges_on then
    for r in select q.id, q.space_id, q.author_id from public.posts q
      where q.kind = 'question' and q.space_id is not null and private.is_guide_space(q.space_id)
        and q.created_at < now() - make_interval(hours => g.nudge_after_hours) and q.created_at > now() - interval '7 days'
        and q.hidden_at is null and q.trashed_at is null and not private.is_ai_account(q.author_id)
        and not exists (select 1 from public.comments c where c.post_id = q.id)
        and not exists (select 1 from public.guide_jobs j where j.dedupe_key = 'nudge:' || q.id::text)
      limit 20
    loop
      select coalesce(array_agg(x.author_id), '{}') into people from (
        select distinct o.author_id from public.posts o join public.post_tags t on t.post_id = o.id
        where t.tag in (select t2.tag from public.post_tags t2 where t2.post_id = r.id)
          and o.id <> r.id and o.author_id <> r.author_id and o.created_at > now() - interval '90 days'
          and o.hidden_at is null and o.trashed_at is null and private.guide_may_tag(o.author_id)
          and (o.space_id is null or not exists (select 1 from public.spaces s where s.id = o.space_id and s.visibility in ('private', 'application'))
               or exists (select 1 from public.space_members m where m.space_id = r.space_id and m.profile_id = o.author_id))
        limit 3) x;
      continue when cardinality(people) = 0;
      if private.queue_guide_job('nudge', 'nudge:' || r.id::text, r.author_id, null, r.space_id, r.id, null,
          jsonb_build_object('mentionIds', to_jsonb(people), 'peopleIds', to_jsonb(people))) then n := n + 1; end if;
    end loop;
  end if;

  -- Join anniversaries, in the Lounge.
  if g.milestones_on and lounge is not null then
    for r in select p.id, extract(year from now())::int - extract(year from p.created_at)::int years from public.profiles p
      where to_char(p.created_at, 'MM-DD') = to_char(now(), 'MM-DD') and p.created_at < now() - interval '300 days'
        and private.guide_may_tag(p.id)
      limit 50
    loop
      if private.queue_guide_job('milestone', 'anniversary:' || r.id::text || ':' || to_char(now(), 'YYYY'), r.id, null, lounge, null, null,
          jsonb_build_object('milestone', 'join_anniversary', 'years', r.years, 'mentionIds', to_jsonb(array[r.id]))) then n := n + 1; end if;
    end loop;
  end if;

  -- Welcome emails, a day after the email address is verified.
  if g.emails_on and g.welcome_email_on then
    for r in select u.id from auth.users u
      where u.email_confirmed_at between now() - interval '7 days' and now() - interval '1 day'
        and private.guide_may_email(u.id)
        and not exists (select 1 from public.guide_jobs j where j.dedupe_key = 'welcome_email:' || u.id::text)
      limit 200
    loop
      if private.queue_guide_job('welcome_email', 'welcome_email:' || r.id::text, r.id, null, null, null, null, '{}'::jsonb) then n := n + 1; end if;
    end loop;
  end if;

  -- Check-ins after the set number of days away (once per stretch away).
  if g.emails_on and g.checkin_email_on then
    for r in select u.id, u.last_sign_in_at from auth.users u
      where u.last_sign_in_at < now() - make_interval(days => g.checkin_after_days) and u.last_sign_in_at > now() - interval '365 days'
        and private.guide_may_email(u.id)
        and not exists (select 1 from public.guide_jobs j where j.dedupe_key = 'checkin:' || u.id::text || ':' || to_char(u.last_sign_in_at, 'YYYYMMDD'))
      limit 200
    loop
      if private.queue_guide_job('checkin_email', 'checkin:' || r.id::text || ':' || to_char(r.last_sign_in_at, 'YYYYMMDD'), r.id, null, null, null, null,
          jsonb_build_object('daysAway', extract(day from now() - r.last_sign_in_at)::int)) then n := n + 1; end if;
    end loop;
  end if;
  return n;
end $$;

create or replace function private.mentions_guide(body text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from unnest(private.mentioned_handles(body)) h join public.profiles p on p.id = private.guide_id()
    where lower(coalesce(public.resolve_handle(h), h)) = lower(p.handle::text))
$$;

create or replace function private.guide_watch_posts() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.space_id is null or private.is_ai_account(new.author_id) or not private.is_guide_space(new.space_id) then return null; end if;
  if not exists (select 1 from public.posts p where p.author_id = new.author_id and p.id <> new.id) then
    perform private.queue_guide_job('milestone', 'first_post:' || new.author_id::text, new.author_id, null, new.space_id, new.id, null,
      jsonb_build_object('milestone', 'first_post', 'mentionIds', to_jsonb(array[new.author_id])));
  end if;
  if private.mentions_guide(new.body) then
    perform private.queue_guide_job('reply', 'reply:' || new.id::text || ':post', new.author_id, null, new.space_id, new.id, null,
      jsonb_build_object('mentionIds', to_jsonb(array[new.author_id])));
  end if;
  return null;
end $$;

create or replace function private.guide_watch_comments() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.posts;
begin
  select * into p from public.posts x where x.id = new.post_id;
  if private.is_ai_account(new.author_id) or p.space_id is null or not private.is_guide_space(p.space_id) then return null; end if;
  if p.author_id = private.guide_id() or private.mentions_guide(new.body) then
    perform private.queue_guide_job('reply', 'reply:' || new.post_id::text || ':' || new.id::text, new.author_id, null, p.space_id,
      new.post_id, new.id, jsonb_build_object('mentionIds', to_jsonb(array[new.author_id])));
  end if;
  return null;
end $$;

create or replace function private.guide_watch_films() returns trigger
language plpgsql security definer set search_path = '' as $$
declare lounge uuid := (select g.space_id from public.guide_spaces g join public.spaces s on s.id = g.space_id where s.kind = 'lounge');
begin
  if new.status = 'listed' and old.status is distinct from 'listed' and lounge is not null and new.audience = 'members' then
    perform private.queue_guide_job('milestone', 'film:' || new.id::text, new.owner_id, null, lounge, null, null,
      jsonb_build_object('milestone', case new.kind when 'rough_cut' then 'rough_cut_shared' else 'screening_listed' end,
        'filmTitle', new.title, 'path', case new.kind when 'rough_cut' then '/rough-cuts/' else '/screening/' end || new.id::text,
        'mentionIds', to_jsonb(array[new.owner_id])));
  end if;
  return null;
end $$;

create or replace function public.guide_claim_jobs(max_jobs int default 5) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g public.guide_settings;
  j public.guide_jobs;
  problem text;
  result jsonb := '[]'::jsonb;
  ctx jsonb;
  waiting text := null;
begin
  select * into g from public.guide_settings;
  for j in select * from public.guide_jobs x where x.status = 'queued' order by x.created_at limit 200 for update skip locked loop
    exit when jsonb_array_length(result) >= greatest(least(coalesce(max_jobs, 5), 20), 1);
    problem := private.guide_job_problem(j);
    if problem like 'skip:%' then
      update public.guide_jobs set status = 'skipped', last_error = problem, done_at = now() where id = j.id;
      perform private.guide_log_line('guide', 'skipped', j.kind, j.id, j.target_profile_id, j.space_id, j.post_id, substr(problem, 6));
      continue;
    elsif problem is not null then
      waiting := coalesce(waiting, substr(problem, 6));
      continue;
    end if;
    update public.guide_jobs set status = 'working', claimed_at = now(), attempts = attempts + 1 where id = j.id;
    ctx := jsonb_build_object(
      'jobId', j.id, 'kind', j.kind,
      'member', case when j.target_profile_id is not null then private.guide_member_facts(j.target_profile_id) end,
      'other', case when j.other_profile_id is not null then private.guide_member_facts(j.other_profile_id) end,
      'people', coalesce((select jsonb_agg(private.guide_member_facts(x::uuid)) from jsonb_array_elements_text(coalesce(j.data->'peopleIds', '[]')) x), '[]'),
      'mentionHandles', coalesce((select jsonb_agg(p.handle::text) from jsonb_array_elements_text(coalesce(j.data->'mentionIds', '[]')) x
        join public.profiles p on p.id = x::uuid where private.guide_may_tag(p.id)), '[]'),
      'space', (select jsonb_build_object('name', s.name, 'path', '/spaces/' || s.slug, 'about', left(coalesce(s.tagline, ''), 200)) from public.spaces s where s.id = j.space_id),
      'spaces', coalesce(j.data->'spaces', '[]'),
      'milestone', j.data->'milestone', 'years', j.data->'years', 'filmTitle', j.data->'filmTitle', 'path', j.data->'path',
      'daysAway', j.data->'daysAway', 'note', j.data->'note',
      -- The post or comment being answered, only from a guide Space the member could read anyway.
      'post', (select jsonb_build_object('title', p.title, 'body', left(p.body, 2000), 'authorFirstName', split_part(btrim(a.display_name), ' ', 1))
        from public.posts p join public.profiles a on a.id = p.author_id
        where p.id = j.post_id and p.space_id is not null and private.is_guide_space(p.space_id)),
      'comment', (select jsonb_build_object('body', left(c.body, 1000), 'authorFirstName', split_part(btrim(a.display_name), ' ', 1))
        from public.comments c join public.profiles a on a.id = c.author_id where c.id = j.comment_id),
      'guideName', (select p.display_name from public.profiles p where p.id = g.guide_profile_id),
      'tone', g.tone, 'model', g.model, 'siteUrl', g.site_url);
    result := result || jsonb_build_array(ctx);
  end loop;
  return jsonb_build_object('jobs', result, 'waiting', waiting);
end $$;

create or replace function private.guide_send_dm(target uuid, words text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare gid uuid := private.guide_id(); key text; conv uuid; msg uuid;
begin
  key := least(gid::text, target::text) || ':' || greatest(gid::text, target::text);
  select c.id into conv from public.conversations c where c.pair_key = key;
  if conv is null then
    insert into public.conversations (pair_key) values (key) returning id into conv;
    insert into public.conversation_members (conversation_id, profile_id, last_read_at) values (conv, gid, now()), (conv, target, null);
  end if;
  insert into public.direct_messages (conversation_id, sender_id, body) values (conv, gid, words) returning id into msg;
  update public.conversations set last_message_at = now() where id = conv;
  update public.conversation_members set hidden_at = null where conversation_id = conv;
  perform private.notify_link(target, 'message', gid, '/messages/' || conv::text);
  return msg;
end $$;

create or replace function public.guide_store_output(job bigint, body text, input_tokens int default 0, output_tokens int default 0) returns text
language plpgsql security definer set search_path = '' as $$
declare
  g public.guide_settings;
  j public.guide_jobs;
  problem text;
  words text := private.clean_rich_text(body);
  handles text[];
  problems text[];
  new_post uuid;
begin
  select * into g from public.guide_settings;
  select * into j from public.guide_jobs x where x.id = job for update;
  if j.id is null then raise exception 'Job not found.'; end if;
  if j.status <> 'working' then return 'skipped: not claimed'; end if;
  -- Count the tokens whatever happens next: they were spent.
  if coalesce(input_tokens, 0) > 0 or coalesce(output_tokens, 0) > 0 then
    insert into public.ai_usage (day, feature, calls, input_tokens, output_tokens) values (current_date, 'guide', 1, greatest(input_tokens, 0), greatest(output_tokens, 0))
      on conflict (day, feature) do update set calls = public.ai_usage.calls + 1, input_tokens = public.ai_usage.input_tokens + excluded.input_tokens,
        output_tokens = public.ai_usage.output_tokens + excluded.output_tokens;
  end if;
  problem := private.guide_job_problem(j);
  if problem like 'skip:%' then
    update public.guide_jobs set status = 'skipped', last_error = problem, done_at = now() where id = j.id;
    perform private.guide_log_line('guide', 'skipped', j.kind, j.id, j.target_profile_id, j.space_id, j.post_id, substr(problem, 6));
    return 'skipped: ' || substr(problem, 6);
  elsif problem is not null then
    update public.guide_jobs set status = 'queued', claimed_at = null where id = j.id;
    return 'waiting: ' || substr(problem, 6);
  end if;
  -- Links to the site's own pages may be written as paths; they're stored as full addresses, as the rich text rules want.
  words := regexp_replace(words, '\]\((/[A-Za-z0-9/_#?=&.-]*)\)', '](' || g.site_url || '\1)', 'g');
  select coalesce(array_agg(p.handle::text), '{}') into handles from jsonb_array_elements_text(coalesce(j.data->'mentionIds', '[]')) x
    join public.profiles p on p.id = x::uuid where private.guide_may_tag(p.id);
  problems := case private.guide_job_category(j.kind)
    when 'email' then private.guide_text_problems(words, 3000, 'Emails', g.site_url, '{}')
    when 'message' then private.guide_text_problems(words, 2000, 'Messages', g.site_url, '{}')
    else private.guide_text_problems(words, case when j.post_id is null then 2000 else 1000 end, case when j.post_id is null then 'Posts' else 'Comments' end, g.site_url, handles) end;
  if cardinality(problems) > 0 then
    update public.guide_jobs set status = 'refused', last_error = left(problems[1], 300), done_at = now() where id = j.id;
    perform private.guide_log_line('guide', 'refused', j.kind, j.id, j.target_profile_id, j.space_id, j.post_id, problems[1]);
    return 'refused: ' || problems[1];
  end if;

  if j.kind in ('welcome', 'starter') or (j.kind = 'milestone' and j.post_id is null) then
    -- Like any member's post in a Space: its members read it, visitors never do.
    insert into public.posts (author_id, space_id, visibility, body) values (g.guide_profile_id, j.space_id, 'space', words) returning id into new_post;
    perform private.guide_log_line('guide', 'post', j.kind, j.id, j.target_profile_id, j.space_id, new_post, words);
  elsif j.kind in ('nudge', 'reply', 'milestone') then
    insert into public.comments (post_id, author_id, body) values (j.post_id, g.guide_profile_id, words);
    new_post := j.post_id;
    perform private.guide_log_line('guide', 'comment', j.kind, j.id, j.target_profile_id, j.space_id, j.post_id, words);
  elsif j.kind = 'introduction' then
    perform private.guide_send_dm(j.target_profile_id, words);
    perform private.guide_send_dm(j.other_profile_id, words);
    perform private.guide_log_line('guide', 'message', j.kind, j.id, j.target_profile_id, null, null, words);
    perform private.guide_log_line('guide', 'message', j.kind, j.id, j.other_profile_id, null, null, words);
  else
    perform private.queue_email(case j.kind when 'welcome_email' then 'guide_welcome' when 'checkin_email' then 'guide_checkin' else 'guide_note' end,
      j.target_profile_id, null, jsonb_build_object('message', words, 'guideName', (select p.display_name from public.profiles p where p.id = g.guide_profile_id)));
    perform private.guide_log_line('guide', 'email', j.kind, j.id, j.target_profile_id, null, null, words);
  end if;
  update public.guide_jobs set status = 'done', done_at = now(), last_error = null where id = j.id;
  return 'done';
end $$;

create or replace function public.guide_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g public.guide_settings; gp public.profiles; today timestamptz := date_trunc('day', now());
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sees the guide''s settings.'; end if;
  select * into g from public.guide_settings;
  select * into gp from public.profiles p where p.id = g.guide_profile_id;
  return jsonb_build_object(
    'settings', to_jsonb(g) - 'id' - 'guide_profile_id' - 'updated_by',
    'guide', jsonb_build_object('id', gp.id, 'handle', gp.handle, 'displayName', gp.display_name, 'avatar', gp.avatar),
    'spaceIds', coalesce((select jsonb_agg(s.space_id) from public.guide_spaces s), '[]'),
    'today', jsonb_build_object(
      'posts', (select count(*) from public.guide_log l where l.feature = 'guide' and l.action in ('post', 'comment') and l.at >= today),
      'messages', (select count(*) from public.guide_log l where l.feature = 'guide' and l.action = 'message' and l.at >= today),
      'emails', (select count(*) from public.guide_log l where l.feature = 'guide' and l.action = 'email' and l.at >= today)),
    'queued', (select count(*) from public.guide_jobs j where j.status = 'queued'),
    'spendThisMonth', round(private.ai_spend_this_month(), 2));
end $$;

create or replace function public.save_guide_settings(settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare before_row jsonb; g public.guide_settings; nm text; sid uuid;
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin changes the guide''s settings.'; end if;
  select * into g from public.guide_settings;
  before_row := to_jsonb(g) - 'updated_at' - 'updated_by' - 'id';
  update public.guide_settings set
    guide_on = coalesce((settings->>'guideOn')::boolean, guide_on),
    tone = coalesce(nullif(btrim(settings->>'tone'), ''), tone),
    welcome_on = coalesce((settings->>'welcomeOn')::boolean, welcome_on),
    introductions_on = coalesce((settings->>'introductionsOn')::boolean, introductions_on),
    starters_on = coalesce((settings->>'startersOn')::boolean, starters_on),
    nudges_on = coalesce((settings->>'nudgesOn')::boolean, nudges_on),
    milestones_on = coalesce((settings->>'milestonesOn')::boolean, milestones_on),
    replies_on = coalesce((settings->>'repliesOn')::boolean, replies_on),
    nudge_after_hours = coalesce((settings->>'nudgeAfterHours')::int, nudge_after_hours),
    introductions_per_week = coalesce((settings->>'introductionsPerWeek')::int, introductions_per_week),
    starters_per_week = coalesce((settings->>'startersPerWeek')::int, starters_per_week),
    daily_post_cap = coalesce((settings->>'dailyPostCap')::int, daily_post_cap),
    daily_message_cap = coalesce((settings->>'dailyMessageCap')::int, daily_message_cap),
    daily_email_cap = coalesce((settings->>'dailyEmailCap')::int, daily_email_cap),
    member_message_week_cap = coalesce((settings->>'memberMessageWeekCap')::int, member_message_week_cap),
    member_email_week_cap = coalesce((settings->>'memberEmailWeekCap')::int, member_email_week_cap),
    member_email_month_cap = coalesce((settings->>'memberEmailMonthCap')::int, member_email_month_cap),
    emails_on = coalesce((settings->>'emailsOn')::boolean, emails_on),
    welcome_email_on = coalesce((settings->>'welcomeEmailOn')::boolean, welcome_email_on),
    checkin_email_on = coalesce((settings->>'checkinEmailOn')::boolean, checkin_email_on),
    checkin_after_days = coalesce((settings->>'checkinAfterDays')::int, checkin_after_days),
    monthly_spend_limit_usd = coalesce((settings->>'monthlySpendLimitUsd')::numeric, monthly_spend_limit_usd),
    model = coalesce(nullif(btrim(settings->>'model'), ''), model),
    updated_at = now(), updated_by = auth.uid();
  -- Name and picture live on the guide's own profile.
  nm := nullif(btrim(settings->>'name'), '');
  if nm is not null then
    if char_length(nm) not between 2 and 40 then raise exception 'Give the guide a name of 2 to 40 characters.'; end if;
    update public.profiles set display_name = nm where id = g.guide_profile_id;
  end if;
  if settings ? 'avatar' then
    if settings->'avatar' <> 'null'::jsonb then perform private.raise_problems(array_remove(array[private.picture_problem(settings->'avatar')], null)); end if;
    update public.profiles set avatar = nullif(settings->'avatar', 'null'::jsonb) where id = g.guide_profile_id;
  end if;
  if settings ? 'spaceIds' then
    if exists (select 1 from jsonb_array_elements_text(settings->'spaceIds') x join public.spaces s on s.id = x::uuid where s.kind = 'lab') then
      raise exception 'The guide never acts in Indie Film Lab.';
    end if;
    delete from public.guide_spaces;
    for sid in select x::uuid from jsonb_array_elements_text(settings->'spaceIds') x loop
      insert into public.guide_spaces (space_id) select sid where exists (select 1 from public.spaces s where s.id = sid and s.trashed_at is null) on conflict do nothing;
    end loop;
  end if;
  perform private.write_audit_about('ai', 'Changed the AI guide''s settings', null, null, before_row,
    (select to_jsonb(x) - 'updated_at' - 'updated_by' - 'id' from public.guide_settings x));
end $$;

create or replace function private.price_ai_usage() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c jsonb := private.ai_current(); din bigint; dout bigint;
begin
  din := new.input_tokens - case when tg_op = 'UPDATE' then old.input_tokens else 0 end;
  dout := new.output_tokens - case when tg_op = 'UPDATE' then old.output_tokens else 0 end;
  new.cost_usd := case when tg_op = 'UPDATE' then old.cost_usd else 0 end
    + (greatest(din, 0) * (c->>'inputPrice')::numeric + greatest(dout, 0) * (c->>'outputPrice')::numeric) / 1000000.0;
  return new;
end $$;

create or replace function public.my_conversations(include_archived boolean default false) returns table (
  conversation_id uuid, member jsonb, last_body text, last_sender uuid, last_message_at timestamptz, unread int, archived boolean, can_reply boolean)
language sql stable security definer set search_path = '' as $$
  select c.id,
    jsonb_build_object('id', p.id, 'handle', p.handle, 'displayName', p.display_name, 'avatar', p.avatar),
    (select d.body from public.direct_messages d where d.conversation_id = c.id and d.hidden_at is null order by d.created_at desc limit 1),
    (select d.sender_id from public.direct_messages d where d.conversation_id = c.id and d.hidden_at is null order by d.created_at desc limit 1),
    c.last_message_at,
    (select count(*)::int from public.direct_messages d where d.conversation_id = c.id and d.hidden_at is null and d.sender_id is distinct from auth.uid()
       and (mine.last_read_at is null or d.created_at > mine.last_read_at)),
    mine.hidden_at is not null,
    private.can_message(auth.uid(), p.id)
  from public.conversation_members mine
  join public.conversations c on c.id = mine.conversation_id
  join public.conversation_members other on other.conversation_id = c.id and other.profile_id <> mine.profile_id
  join public.profiles p on p.id = other.profile_id
  where mine.profile_id = auth.uid() and (include_archived or mine.hidden_at is null)
    and p.trashed_at is null and not private.blocked_between(auth.uid(), p.id)
  order by c.last_message_at desc
  limit 200
$$;

-- The other guide accounts go (their posts, comments and settings with them).
create temporary table gone_guides as select g.profile_id from public.guides g where not g.is_default;
delete from public.guides where not is_default;
delete from auth.users where id in (select profile_id from gone_guides);
drop table gone_guides;

alter table public.guide_jobs drop column guide_id;
alter table public.guide_log drop column guide_id;
drop function if exists private.guide_acts_in(uuid, uuid);
drop function if exists private.guide_is_live(uuid);
drop function if exists private.guide_profile_of(uuid);
drop function if exists private.mentioned_guides(text);
drop table public.guide_assignments;
drop table public.guides;
drop function if exists private.default_guide();
drop function if exists private.create_guide_account(uuid, text, text);
drop function if exists private.refuse_lab_assignment();
drop function if exists private.guide_must_be_ai();

alter table public.guide_jobs drop constraint guide_jobs_kind_check;
alter table public.guide_jobs add constraint guide_jobs_kind_check check (kind in ('welcome', 'introduction', 'starter', 'nudge', 'milestone', 'reply', 'welcome_email', 'checkin_email', 'note_email'));
alter table public.guide_log drop constraint guide_log_action_check;
alter table public.guide_log add constraint guide_log_action_check check (action in ('post', 'comment', 'message', 'email', 'support_reply', 'skipped', 'refused', 'failed', 'note_requested'));
