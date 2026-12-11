-- Phase 2: custom AI guides, personalities, the engagement guide, guide profiles and chats with a guide
-- (Joey, 2026-11-13, on top of milestone 9b's AI Community Guide).
--
--   1. Admin > Guides: the Super Admin makes any number of AI guides. Each is its own AI account (is_ai, no powers, the
--      AI mark everywhere, out of the directory, counts, Actors & Crew, matching and near-you) with a name, a picture,
--      a short bio, written instructions, an on/off switch, the behaviour switches, and a scope:
--        community  the whole community (welcomes, introductions, milestones, emails) plus the Spaces given to it
--        all_open   every public and members-only Space (new ones included), plus private Spaces given to it
--        spaces     only the Spaces given to it
--        draft      nowhere: it can't act
--      Never Indie Film Lab, whatever the scope. Private Spaces only when given to it by name.
--   2. Personalities: a tone preset (friendly, mentor, hype, calm, witty or custom) and a short personality, kept apart
--      from the instructions. Both are Super Admin text and go into the prompt after the fixed safety rules, which they
--      can't change. Neither may claim the guide is a person; the AI mark comes from the account, not the words.
--   3. The existing guide becomes the default community-wide guide (its settings move into its guide row), and a second
--      guide, the engagement guide, starts off: all open Spaces, conversation starters, replies to quiet posts and
--      welcomes for new Space members.
--   4. Guide profiles for members (never visitors): name, picture, AI mark, bio, where it's active, its recent posts.
--   5. Chats with a guide: a member may write to a guide (never the other way round unless the member's "Let the guide
--      message me" allows it, as before). A member's messages to guides: 20 a day by default (Admin), and the shared
--      monthly spend limit. Chats are in the guide log, in "Download my data", deleted with the account, and kept for the
--      set number of days. Guides still read no other direct messages, and nothing from the Lab or private Spaces.
--
-- Shared by every guide: the master switch, the daily caps, the monthly spend limit and the per-member weekly limits
-- (one guide message and one guide email a week per member, across all guides).

-- 0. New kinds of work and log lines ---------------------------------------------------------------------------------

alter table public.guide_jobs drop constraint guide_jobs_kind_check;
alter table public.guide_jobs add constraint guide_jobs_kind_check check (kind in (
  'welcome', 'introduction', 'starter', 'nudge', 'milestone', 'reply', 'welcome_email', 'checkin_email', 'note_email',
  'quiet', 'space_welcome', 'chat'));
alter table public.guide_log drop constraint guide_log_action_check;
alter table public.guide_log add constraint guide_log_action_check check (action in (
  'post', 'comment', 'message', 'email', 'support_reply', 'skipped', 'refused', 'failed', 'note_requested', 'chat'));

-- 1. Guides -----------------------------------------------------------------------------------------------------------

create table public.guides (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles (id) on delete cascade,
  is_default boolean not null default false,
  -- This guide's own switch. The master switch (guide_settings.guide_on) still stops every guide.
  guide_on boolean not null default false,
  scope text not null default 'draft' check (scope in ('community', 'all_open', 'spaces', 'draft')),
  -- The Super Admin's instructions for this guide. Added after the fixed safety rules; never above them.
  instructions text not null default '' check (char_length(instructions) <= 2000),
  tone_preset text not null default 'friendly' check (tone_preset in ('friendly', 'mentor', 'hype', 'calm', 'witty', 'custom')),
  personality text not null default '' check (char_length(personality) <= 500),
  -- Empty: the site's AI provider (Admin, AI guide). Otherwise this guide's own provider and model.
  provider text check (provider is null or provider in ('anthropic', 'openai', 'gemini')),
  model text check (model is null or model ~ '^(claude-|gemini-|gpt-|o[0-9])[a-z0-9.-]{1,60}$'),
  welcome_on boolean not null default false,
  introductions_on boolean not null default false,
  starters_on boolean not null default true,
  nudges_on boolean not null default false,
  milestones_on boolean not null default false,
  replies_on boolean not null default true,
  quiet_replies_on boolean not null default false,
  space_welcome_on boolean not null default false,
  chat_on boolean not null default true,
  welcome_email_on boolean not null default false,
  checkin_email_on boolean not null default false,
  nudge_after_hours int not null default 24 check (nudge_after_hours between 1 and 168),
  quiet_after_hours int not null default 48 check (quiet_after_hours between 1 and 336),
  introductions_per_week int not null default 5 check (introductions_per_week between 0 and 100),
  starters_per_week int not null default 3 check (starters_per_week between 0 and 21),
  checkin_after_days int not null default 30 check (checkin_after_days between 7 and 365),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  constraint custom_tone_needs_words check (tone_preset <> 'custom' or char_length(btrim(personality)) > 0),
  constraint model_needs_provider check (model is null or provider is not null)
);
create unique index guides_one_default on public.guides (is_default) where is_default;

create table public.guide_assignments (
  guide_id uuid not null references public.guides (id) on delete cascade,
  space_id uuid not null references public.spaces (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (guide_id, space_id)
);
create index guide_assignments_by_space on public.guide_assignments (space_id);

create function private.refuse_lab_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.spaces s where s.id = new.space_id and s.kind = 'lab') then
    raise exception 'A guide never acts in Indie Film Lab.';
  end if;
  return new;
end $$;
create trigger refuse_lab_assignment before insert or update on public.guide_assignments for each row execute function private.refuse_lab_assignment();

-- Only AI accounts can be guides.
create function private.guide_must_be_ai() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p where p.id = new.profile_id and p.is_ai) then raise exception 'A guide must be an AI account.'; end if;
  return new;
end $$;
create trigger guide_must_be_ai before insert or update of profile_id on public.guides for each row execute function private.guide_must_be_ai();

-- The existing guide becomes the default, community-wide guide, with the settings it had.
insert into public.guides (profile_id, is_default, guide_on, scope, tone_preset, personality, welcome_on, introductions_on, starters_on,
    nudges_on, milestones_on, replies_on, quiet_replies_on, space_welcome_on, chat_on, welcome_email_on, checkin_email_on,
    nudge_after_hours, introductions_per_week, starters_per_week, checkin_after_days)
  select g.guide_profile_id, true, true, 'community', 'friendly', left(g.tone, 500), g.welcome_on, g.introductions_on, g.starters_on,
    g.nudges_on, g.milestones_on, g.replies_on, false, false, true, g.welcome_email_on, g.checkin_email_on,
    g.nudge_after_hours, g.introductions_per_week, g.starters_per_week, g.checkin_after_days
  from public.guide_settings g;
insert into public.guide_assignments (guide_id, space_id)
  select (select id from public.guides where is_default), s.space_id from public.guide_spaces s join public.spaces sp on sp.id = s.space_id where sp.kind <> 'lab';
drop table public.guide_spaces;

-- What stays site-wide: the master switch, the caps, the spend limit, the email switch, the site address. New: the
-- member's daily limit on messages to guides, and how long guide chats are kept.
alter table public.guide_settings
  drop column tone, drop column welcome_on, drop column introductions_on, drop column starters_on, drop column nudges_on,
  drop column milestones_on, drop column replies_on, drop column nudge_after_hours, drop column introductions_per_week,
  drop column starters_per_week, drop column welcome_email_on, drop column checkin_email_on, drop column checkin_after_days,
  add column chat_daily_limit int not null default 20 check (chat_daily_limit between 0 and 200),
  add column chat_retention_days int not null default 365 check (chat_retention_days between 30 and 3650);

create function private.default_guide() returns uuid
language sql stable security definer set search_path = '' as $$
  select g.id from public.guides g where g.is_default
$$;

alter table public.guide_jobs add column guide_id uuid references public.guides (id) on delete cascade;
update public.guide_jobs set guide_id = private.default_guide();
alter table public.guide_jobs alter column guide_id set default private.default_guide(), alter column guide_id set not null;
alter table public.guide_log add column guide_id uuid references public.guides (id) on delete set null;
update public.guide_log set guide_id = private.default_guide() where feature = 'guide';
create index guide_log_by_guide on public.guide_log (guide_id, at desc);

alter table public.guides enable row level security;
alter table public.guide_assignments enable row level security;
-- No reading rules: the Super Admin reads guides through guides_admin(), members through guide_profile().

-- 2. Making a guide account ---------------------------------------------------------------------------------------------

-- A sign-in record with no email and no password (nobody can sign in as it), the profile the sign-up step makes, marked
-- AI, out of the Lounge, closed to ordinary messages, with no digest or guide emails.
create function private.create_guide_account(account uuid, name text, wanted_handle text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c text; h text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values (account, null, jsonb_build_object('display_name', name, 'handle', wanted_handle));
  for c in select column_name from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and data_type in ('character varying', 'text')
      and column_name in ('confirmation_token', 'recovery_token', 'email_change_token_new', 'email_change',
        'email_change_token_current', 'phone_change', 'phone_change_token', 'reauthentication_token')
  loop
    execute format('update auth.users set %I = coalesce(%I, '''') where id = %L', c, c, account);
  end loop;
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'aud') then
    execute format($q$update auth.users set aud = coalesce(aud, 'authenticated'), role = coalesce(role, 'authenticated'),
      instance_id = coalesce(instance_id, '00000000-0000-0000-0000-000000000000') where id = %L$q$, account);
  end if;
  delete from public.space_members where profile_id = account;
  -- The handle asked for, if it's free; otherwise the sign-up step's numbered one.
  h := lower(coalesce(wanted_handle, ''));
  update public.profiles set is_ai = true,
      handle = case when h ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(h) between 3 and 30
        and not exists (select 1 from public.profiles o where o.handle = h and o.id <> account) then h else handle end
    where id = account;
  update public.account_settings set who_can_message = 'nobody', email_digest = 'off', guide_email = false where profile_id = account;
  return account;
end $$;

-- The engagement guide: off to start with, all open Spaces, friendly.
do $$ begin perform private.create_guide_account('a1de0000-0000-4000-8000-000000000002', 'Engagement guide', 'engagement-guide'); end $$;
update public.profiles set bio = 'An AI guide that keeps conversations going in the Spaces: open questions, a word on quiet posts and a welcome for new Space members. It is an AI and has no powers.'
  where id = 'a1de0000-0000-4000-8000-000000000002';
insert into public.guides (profile_id, guide_on, scope, tone_preset, instructions, welcome_on, introductions_on, starters_on, nudges_on,
    milestones_on, replies_on, quiet_replies_on, space_welcome_on, chat_on, welcome_email_on, checkin_email_on)
  values ('a1de0000-0000-4000-8000-000000000002', false, 'all_open', 'friendly',
    'Keep conversations going in the Spaces. Ask open, easy questions about making films, give a friendly word on posts nobody has answered yet, and welcome people who just joined a Space.',
    false, false, true, false, false, true, true, true, true, false, false);

-- 3. Where each guide acts, and what it may do --------------------------------------------------------------------------

create function private.guide_profile_of(which uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select g.profile_id from public.guides g where g.id = which
$$;

-- The master switch and the guide's own switch are on, and it isn't a draft.
create function private.guide_is_live(which uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.guides g, public.guide_settings s where g.id = which and s.guide_on and g.guide_on and g.scope <> 'draft')
$$;

-- Never the Lab or a trashed Space; a Space given to it by name; or, for all_open, every public and members-only Space.
create function private.guide_acts_in(which uuid, space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.guides g join public.spaces s on s.id = space
    where g.id = which and g.scope <> 'draft' and s.kind <> 'lab' and s.trashed_at is null
      and (exists (select 1 from public.guide_assignments a where a.guide_id = g.id and a.space_id = s.id)
        or (g.scope = 'all_open' and s.visibility in ('public', 'members'))))
$$;

-- milestone 9b's name for "the guide": the default guide's account.
create or replace function private.guide_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select g.profile_id from public.guides g where g.is_default
$$;

-- Whether any guide acts in a Space.
create or replace function private.is_guide_space(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.guides g where private.guide_acts_in(g.id, space))
$$;

-- "Let the guide mention me" plus "Who can tag me" (people I share a Space with: a Space this guide acts in, not the Lounge).
create function private.guide_may_tag(target uuid, which uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.guide_can_consider(target) and coalesce((
    select s.guide_mention and case s.who_can_tag
      when 'everyone' then true
      when 'nobody' then false
      else exists (select 1 from public.space_members m join public.spaces sp on sp.id = m.space_id
        where m.profile_id = target and sp.kind <> 'lounge' and private.guide_acts_in(which, m.space_id))
    end from public.account_settings s where s.profile_id = target), false)
$$;
create or replace function private.guide_may_tag(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.guide_may_tag(target, private.default_guide())
$$;

-- "Let the guide message me" plus "Who can message me" and blocks: for messages a guide starts.
create function private.guide_may_message(target uuid, which uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.guide_can_consider(target) and not private.blocked_between(target, private.guide_profile_of(which)) and coalesce((
    select s.guide_message and case s.who_can_message
      when 'everyone' then true
      when 'nobody' then false
      else exists (select 1 from public.space_members m where m.profile_id = target and private.guide_acts_in(which, m.space_id))
    end from public.account_settings s where s.profile_id = target), false)
$$;
create or replace function private.guide_may_message(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.guide_may_message(target, private.default_guide())
$$;

create function private.guide_home_space(who uuid, which uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.space_id from public.space_members m join public.spaces s on s.id = m.space_id
      where m.profile_id = who and s.kind = 'group' and s.trashed_at is null and private.guide_acts_in(which, m.space_id) order by m.joined_at desc limit 1),
    (select s.id from public.spaces s where s.kind = 'lounge' and private.guide_acts_in(which, s.id)))
$$;
create or replace function private.guide_home_space(who uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select private.guide_home_space(who, private.default_guide())
$$;

-- The first live community-wide guide acting in a Space (for welcomes and milestones there).
create function private.community_guide_for(space uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select g.id from public.guides g where g.scope = 'community' and private.guide_acts_in(g.id, space)
  order by g.is_default desc, g.created_at limit 1
$$;

-- The guides @mentioned in some words.
create function private.mentioned_guides(body text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct g.id), '{}') from unnest(private.mentioned_handles(body)) h
    join public.profiles p on lower(p.handle::text) = lower(coalesce(public.resolve_handle(h), h))
    join public.guides g on g.profile_id = p.id
$$;
create or replace function private.mentions_guide(body text) returns boolean
language sql stable security definer set search_path = '' as $$
  select cardinality(private.mentioned_guides(body)) > 0
$$;

-- Words for a personality or instructions may not make the guide out to be a person.
create function private.claims_to_be_human(words text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(words, '') ~* '(not|never|isn''?t|aren''?t)\s+(an?\s+)?(ai|bot|machine|robot|computer)\M'
    or coalesce(words, '') ~* '(pretend|claim|say|act|insist|tell\s+\w+)\w*\s+(to\s+be|you\s+are|you''re|that\s+you\s+are|like)\s+(an?\s+)?(real\s+)?(human|person|people|man|woman)\M'
    or coalesce(words, '') ~* '\m(you\s+are|you''re|i\s+am|i''m)\s+(an?\s+)?(real\s+)?(human|person)\M'
$$;

-- 4. Caps and switches, for every guide ----------------------------------------------------------------------------------

create or replace function private.guide_job_category(kind text) returns text
language sql immutable set search_path = '' as $$
  select case when kind = 'introduction' then 'message' when kind = 'chat' then 'chat' when kind like '%_email' then 'email' else 'post' end
$$;

create or replace function private.guide_job_problem(j public.guide_jobs) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  s public.guide_settings;
  g public.guides;
  cat text := private.guide_job_category(j.kind);
  today timestamptz := date_trunc('day', now());
  who uuid;
begin
  select * into s from public.guide_settings;
  select * into g from public.guides x where x.id = j.guide_id;
  if g.id is null then return 'skip:no_guide'; end if;
  if not s.guide_on or not g.guide_on then return 'wait:off'; end if;
  if g.scope = 'draft' then return 'skip:out_of_scope'; end if;
  -- The whole-community work belongs to community-wide guides; a note from the Super Admin to the default guide.
  if j.kind in ('welcome', 'introduction', 'milestone', 'welcome_email', 'checkin_email', 'note_email') and g.scope <> 'community' then
    return 'skip:out_of_scope';
  end if;
  if (j.kind = 'welcome' and not g.welcome_on) or (j.kind = 'introduction' and not g.introductions_on)
     or (j.kind = 'starter' and not g.starters_on) or (j.kind = 'nudge' and not g.nudges_on)
     or (j.kind = 'milestone' and not g.milestones_on) or (j.kind = 'reply' and not g.replies_on)
     or (j.kind = 'quiet' and not g.quiet_replies_on) or (j.kind = 'space_welcome' and not g.space_welcome_on)
     or (cat = 'email' and not s.emails_on) or (j.kind = 'welcome_email' and not g.welcome_email_on)
     or (j.kind = 'checkin_email' and not g.checkin_email_on) then
    return 'wait:behaviour_off';
  end if;
  if j.kind = 'chat' and not g.chat_on then return 'skip:chat_off'; end if;
  if j.kind = 'chat' and j.created_at < now() - interval '1 day' then return 'skip:stale'; end if;
  if private.ai_spend_this_month() >= s.monthly_spend_limit_usd then return 'wait:spend_limit'; end if;
  -- The daily caps are shared by every guide.
  if cat = 'post' and (select count(*) from public.guide_log l where l.feature = 'guide' and l.action in ('post', 'comment') and l.at >= today) >= s.daily_post_cap then
    return 'wait:daily_post_cap';
  end if;
  if cat = 'message' and (select count(*) from public.guide_log l where l.feature = 'guide' and l.action = 'message' and l.at >= today) >= s.daily_message_cap then
    return 'wait:daily_message_cap';
  end if;
  if cat = 'email' and (select count(*) from public.guide_log l where l.feature = 'guide' and l.action = 'email' and l.at >= today) >= s.daily_email_cap then
    return 'wait:daily_email_cap';
  end if;
  -- Where it acts: only its own Spaces, never the Lab.
  if cat = 'post' and (j.space_id is null or not private.guide_acts_in(g.id, j.space_id)) then return 'skip:not_a_guide_space'; end if;
  if cat = 'chat' then
    if not private.is_active_member(j.target_profile_id) or private.blocked_between(j.target_profile_id, g.profile_id) then return 'skip:member_gone'; end if;
  end if;
  if cat = 'message' then
    foreach who in array array[j.target_profile_id, j.other_profile_id] loop
      if who is null or not private.guide_may_message(who, g.id) or not coalesce((select a.guide_introduce from public.account_settings a where a.profile_id = who), false) then
        return 'skip:member_switch';
      end if;
      -- One guide message a week per member, whichever guide.
      if (select count(*) from public.guide_log l where l.action = 'message' and l.target_profile_id = who and l.at > now() - interval '7 days') >= s.member_message_week_cap then
        return 'skip:member_message_cap';
      end if;
    end loop;
  end if;
  if cat = 'email' then
    if not private.guide_may_email(j.target_profile_id) then return 'skip:member_switch'; end if;
    if (select count(*) from public.guide_log l where l.action = 'email' and l.target_profile_id = j.target_profile_id and l.at > now() - interval '7 days') >= s.member_email_week_cap then
      return 'skip:member_email_week_cap';
    end if;
    if (select count(*) from public.guide_log l where l.action = 'email' and l.target_profile_id = j.target_profile_id and l.at > now() - interval '30 days') >= s.member_email_month_cap then
      return 'skip:member_email_month_cap';
    end if;
  end if;
  if j.kind in ('welcome', 'milestone', 'space_welcome') and j.target_profile_id is not null and not private.guide_may_tag(j.target_profile_id, g.id) then
    return 'skip:member_switch';
  end if;
  if j.post_id is not null and not exists (select 1 from public.posts p where p.id = j.post_id and p.hidden_at is null and p.trashed_at is null) then
    return 'skip:post_gone';
  end if;
  if j.kind in ('reply', 'quiet') and (select count(*) from public.comments c where c.post_id = j.post_id and c.author_id = g.profile_id
      and c.created_at > now() - interval '1 day') >= 3 then
    return 'skip:enough_replies_today';
  end if;
  return null;
end $$;

-- 5. Rules that choose the work, for each live guide ----------------------------------------------------------------------

create or replace function public.guide_plan_jobs() returns int
language plpgsql security definer set search_path = '' as $$
declare
  s public.guide_settings;
  g public.guides;
  n int := 0;
  r record;
  people uuid[];
  spaces_json jsonb;
  home uuid;
  lounge uuid := (select x.id from public.spaces x where x.kind = 'lounge');
  left_this_week int;
begin
  select * into s from public.guide_settings;
  -- Guide chats are kept for the set number of days, whether or not the guides are on.
  delete from public.direct_messages d where d.created_at < now() - make_interval(days => s.chat_retention_days)
    and exists (select 1 from public.conversation_members m join public.profiles p on p.id = m.profile_id where m.conversation_id = d.conversation_id and p.is_ai);
  if not s.guide_on then return 0; end if;

  for g in select * from public.guides x where x.guide_on and x.scope <> 'draft' order by x.is_default desc, x.created_at loop
    if g.scope = 'community' then
      -- Welcomes: new in the last week, set up (or an hour old), not welcomed yet (by any guide).
      if g.welcome_on then
        for r in select p.id from public.profiles p
          where p.created_at > now() - interval '7 days' and (p.onboarding_finished_at is not null or p.created_at < now() - interval '1 hour')
            and private.guide_can_consider(p.id) and private.guide_may_tag(p.id, g.id)
            and not exists (select 1 from public.guide_jobs j where j.dedupe_key = 'welcome:' || p.id::text)
          order by p.created_at limit 50
        loop
          home := private.guide_home_space(r.id, g.id);
          continue when home is null;
          people := array(select x from unnest(private.guide_people_like(r.id, 6)) x where private.guide_may_tag(x, g.id) limit 3);
          select coalesce(jsonb_agg(jsonb_build_object('name', sp.name, 'path', '/spaces/' || sp.slug)), '[]') into spaces_json from (
            select sp.name, sp.slug from public.spaces sp
            where sp.kind = 'group' and sp.visibility in ('public', 'members') and sp.trashed_at is null
              and not exists (select 1 from public.space_members m where m.space_id = sp.id and m.profile_id = r.id)
            order by (select count(*) from public.space_members m where m.space_id = sp.id) desc limit 2) sp;
          insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, space_id, data)
            values (g.id, 'welcome', 'welcome:' || r.id::text, r.id, home,
              jsonb_build_object('mentionIds', to_jsonb(array[r.id] || people), 'peopleIds', to_jsonb(people), 'spaces', spaces_json))
            on conflict (dedupe_key) do nothing;
          if found then n := n + 1; end if;
        end loop;
      end if;

      -- Introductions: pairs who share a primary role or a shown city, both allow it, never introduced before.
      if g.introductions_on then
        left_this_week := g.introductions_per_week - (select count(*) from public.guide_jobs j where j.kind = 'introduction' and j.guide_id = g.id and j.created_at > now() - interval '7 days');
        if left_this_week > 0 then
          for r in select a.id a_id, b.id b_id from public.profiles a join public.profiles b on b.id > a.id
            where private.guide_can_consider(a.id) and private.guide_can_consider(b.id)
              and coalesce((select x.guide_introduce from public.account_settings x where x.profile_id = a.id), false)
              and coalesce((select x.guide_introduce from public.account_settings x where x.profile_id = b.id), false)
              and private.guide_may_message(a.id, g.id) and private.guide_may_message(b.id, g.id)
              and not private.blocked_between(a.id, b.id)
              and b.id = any (private.guide_people_like(a.id, 20))
              and not exists (select 1 from public.guide_jobs j where j.dedupe_key = 'intro:' || a.id::text || ':' || b.id::text)
              and not exists (select 1 from public.guide_jobs j where j.kind = 'introduction' and j.created_at > now() - interval '30 days'
                              and (a.id in (j.target_profile_id, j.other_profile_id) or b.id in (j.target_profile_id, j.other_profile_id)))
            order by a.created_at desc limit left_this_week
          loop
            insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, other_profile_id)
              values (g.id, 'introduction', 'intro:' || r.a_id::text || ':' || r.b_id::text, r.a_id, r.b_id) on conflict (dedupe_key) do nothing;
            if found then n := n + 1; end if;
          end loop;
        end if;
      end if;

      -- Join anniversaries, in the Lounge, when this guide acts there.
      if g.milestones_on and lounge is not null and private.guide_acts_in(g.id, lounge) then
        for r in select p.id, extract(year from now())::int - extract(year from p.created_at)::int years from public.profiles p
          where to_char(p.created_at, 'MM-DD') = to_char(now(), 'MM-DD') and p.created_at < now() - interval '300 days'
            and private.guide_may_tag(p.id, g.id)
          limit 50
        loop
          insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, space_id, data)
            values (g.id, 'milestone', 'anniversary:' || r.id::text || ':' || to_char(now(), 'YYYY'), r.id, lounge,
              jsonb_build_object('milestone', 'join_anniversary', 'years', r.years, 'mentionIds', to_jsonb(array[r.id])))
            on conflict (dedupe_key) do nothing;
          if found then n := n + 1; end if;
        end loop;
      end if;

      -- Welcome emails, a day after the email address is verified.
      if s.emails_on and g.welcome_email_on then
        for r in select u.id from auth.users u
          where u.email_confirmed_at between now() - interval '7 days' and now() - interval '1 day'
            and private.guide_may_email(u.id)
            and not exists (select 1 from public.guide_jobs j where j.dedupe_key = 'welcome_email:' || u.id::text)
          limit 200
        loop
          insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id) values (g.id, 'welcome_email', 'welcome_email:' || r.id::text, r.id)
            on conflict (dedupe_key) do nothing;
          if found then n := n + 1; end if;
        end loop;
      end if;

      -- Check-ins after the set number of days away (once per stretch away).
      if s.emails_on and g.checkin_email_on then
        for r in select u.id, u.last_sign_in_at from auth.users u
          where u.last_sign_in_at < now() - make_interval(days => g.checkin_after_days) and u.last_sign_in_at > now() - interval '365 days'
            and private.guide_may_email(u.id)
            and not exists (select 1 from public.guide_jobs j where j.dedupe_key = 'checkin:' || u.id::text || ':' || to_char(u.last_sign_in_at, 'YYYYMMDD'))
          limit 200
        loop
          insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, data)
            values (g.id, 'checkin_email', 'checkin:' || r.id::text || ':' || to_char(r.last_sign_in_at, 'YYYYMMDD'), r.id,
              jsonb_build_object('daysAway', extract(day from now() - r.last_sign_in_at)::int))
            on conflict (dedupe_key) do nothing;
          if found then n := n + 1; end if;
        end loop;
      end if;
    end if;

    -- Conversation starters: a few a week in each of its Spaces, never two within two days (from any guide).
    if g.starters_on and g.starters_per_week > 0 then
      for r in select sp.id space_id from public.spaces sp where private.guide_acts_in(g.id, sp.id)
        and (select count(*) from public.guide_jobs j where j.kind = 'starter' and j.guide_id = g.id and j.space_id = sp.id and j.created_at > now() - interval '7 days') < g.starters_per_week
        and not exists (select 1 from public.guide_jobs j where j.kind = 'starter' and j.space_id = sp.id and j.created_at > now() - interval '2 days')
      loop
        insert into public.guide_jobs (guide_id, kind, dedupe_key, space_id) values (g.id, 'starter', 'starter:' || r.space_id::text || ':' || to_char(now(), 'YYYY-MM-DD'), r.space_id)
          on conflict (dedupe_key) do nothing;
        if found then n := n + 1; end if;
      end loop;
    end if;

    -- Nudges: questions in its Spaces with no answer after the set time; mention a few members who wrote about the same
    -- tags lately and allow tags.
    if g.nudges_on then
      for r in select q.id, q.space_id, q.author_id from public.posts q
        where q.kind = 'question' and q.space_id is not null and private.guide_acts_in(g.id, q.space_id)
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
            and o.hidden_at is null and o.trashed_at is null and private.guide_may_tag(o.author_id, g.id)
            and (o.space_id is null or not exists (select 1 from public.spaces x where x.id = o.space_id and x.visibility in ('private', 'application'))
                 or exists (select 1 from public.space_members m where m.space_id = r.space_id and m.profile_id = o.author_id))
          limit 3) x;
        continue when cardinality(people) = 0;
        insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, space_id, post_id, data)
          values (g.id, 'nudge', 'nudge:' || r.id::text, r.author_id, r.space_id, r.id, jsonb_build_object('mentionIds', to_jsonb(people), 'peopleIds', to_jsonb(people)))
          on conflict (dedupe_key) do nothing;
        if found then n := n + 1; end if;
      end loop;
    end if;

    -- Quiet posts: a member's post in its Spaces with no comment after the set time; a friendly word to get it going.
    if g.quiet_replies_on then
      for r in select q.id, q.space_id, q.author_id from public.posts q
        where q.space_id is not null and private.guide_acts_in(g.id, q.space_id)
          and q.created_at < now() - make_interval(hours => g.quiet_after_hours) and q.created_at > now() - interval '7 days'
          and q.hidden_at is null and q.trashed_at is null and not private.is_ai_account(q.author_id)
          and not exists (select 1 from public.comments c where c.post_id = q.id)
          and not exists (select 1 from public.guide_jobs j where j.dedupe_key in ('nudge:' || q.id::text, 'quiet:' || q.id::text))
        order by q.created_at limit 10
      loop
        insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, space_id, post_id, data)
          values (g.id, 'quiet', 'quiet:' || r.id::text, r.author_id, r.space_id, r.id,
            jsonb_build_object('mentionIds', case when private.guide_may_tag(r.author_id, g.id) then to_jsonb(array[r.author_id]) else '[]'::jsonb end))
          on conflict (dedupe_key) do nothing;
        if found then n := n + 1; end if;
      end loop;
    end if;

    -- New Space members: joined one of its group Spaces in the last two days and allow tags.
    if g.space_welcome_on then
      for r in select m.space_id, m.profile_id from public.space_members m join public.spaces sp on sp.id = m.space_id
        where sp.kind = 'group' and private.guide_acts_in(g.id, m.space_id) and m.joined_at > now() - interval '2 days'
          and private.guide_may_tag(m.profile_id, g.id)
          and not exists (select 1 from public.guide_jobs j where j.dedupe_key = 'space_welcome:' || m.space_id::text || ':' || m.profile_id::text)
        order by m.joined_at limit 20
      loop
        insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, space_id, data)
          values (g.id, 'space_welcome', 'space_welcome:' || r.space_id::text || ':' || r.profile_id::text, r.profile_id, r.space_id,
            jsonb_build_object('mentionIds', to_jsonb(array[r.profile_id])))
          on conflict (dedupe_key) do nothing;
        if found then n := n + 1; end if;
      end loop;
    end if;
  end loop;
  return n;
end $$;

-- A member's first post (to the community guide in that Space) and mentions of any guide acting there.
create or replace function private.guide_watch_posts() returns trigger
language plpgsql security definer set search_path = '' as $$
declare which uuid;
begin
  if new.space_id is null or private.is_ai_account(new.author_id) then return null; end if;
  which := private.community_guide_for(new.space_id);
  if which is not null and not exists (select 1 from public.posts p where p.author_id = new.author_id and p.id <> new.id) then
    insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, space_id, post_id, data)
      values (which, 'milestone', 'first_post:' || new.author_id::text, new.author_id, new.space_id, new.id,
        jsonb_build_object('milestone', 'first_post', 'mentionIds', to_jsonb(array[new.author_id])))
      on conflict (dedupe_key) do nothing;
  end if;
  foreach which in array private.mentioned_guides(new.body) loop
    continue when not private.guide_acts_in(which, new.space_id);
    insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, space_id, post_id, data)
      values (which, 'reply', 'reply:' || new.id::text || ':post:' || which::text, new.author_id, new.space_id, new.id,
        jsonb_build_object('mentionIds', to_jsonb(array[new.author_id])))
      on conflict (dedupe_key) do nothing;
  end loop;
  return null;
end $$;

-- A comment that mentions a guide, or answers a guide's post: that guide answers, in its own Spaces.
create or replace function private.guide_watch_comments() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.posts; which uuid; whom uuid[];
begin
  select * into p from public.posts x where x.id = new.post_id;
  if private.is_ai_account(new.author_id) or p.space_id is null then return null; end if;
  whom := private.mentioned_guides(new.body) || coalesce((select array_agg(g.id) from public.guides g where g.profile_id = p.author_id), '{}');
  foreach which in array whom loop
    continue when not private.guide_acts_in(which, p.space_id);
    insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, space_id, post_id, comment_id, data)
      values (which, 'reply', 'reply:' || new.post_id::text || ':' || new.id::text || ':' || which::text, new.author_id, p.space_id,
        new.post_id, new.id, jsonb_build_object('mentionIds', to_jsonb(array[new.author_id])))
      on conflict (dedupe_key) do nothing;
  end loop;
  return null;
end $$;

create or replace function private.guide_watch_films() returns trigger
language plpgsql security definer set search_path = '' as $$
declare lounge uuid := (select s.id from public.spaces s where s.kind = 'lounge'); which uuid;
begin
  which := private.community_guide_for(lounge);
  if new.status = 'listed' and old.status is distinct from 'listed' and which is not null and new.audience = 'members' then
    insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, space_id, data)
      values (which, 'milestone', 'film:' || new.id::text, new.owner_id, lounge,
        jsonb_build_object('milestone', case new.kind when 'rough_cut' then 'rough_cut_shared' else 'screening_listed' end,
          'filmTitle', new.title, 'path', case new.kind when 'rough_cut' then '/rough-cuts/' else '/screening/' end || new.id::text,
          'mentionIds', to_jsonb(array[new.owner_id])))
      on conflict (dedupe_key) do nothing;
  end if;
  return null;
end $$;

-- 6. The Edge Functions' side --------------------------------------------------------------------------------------------

-- What one claimed job needs: the facts, the guide's name, instructions and personality, its provider override, and for
-- a chat the recent messages of that one conversation (never any other).
create function private.guide_job_context(j public.guide_jobs) returns jsonb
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
    'guideName', gp.display_name, 'guideHandle', gp.handle::text,
    'instructions', g.instructions, 'tonePreset', g.tone_preset, 'personality', g.personality,
    'provider', g.provider,
    'model', case when g.provider is not null then coalesce(g.model, (select case g.provider when 'openai' then a.openai_model when 'gemini' then a.gemini_model
      else a.anthropic_model end from public.ai_settings a)) end,
    'siteUrl', s.site_url);
end $$;

create or replace function public.guide_claim_jobs(max_jobs int default 5) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  j public.guide_jobs;
  problem text;
  result jsonb := '[]'::jsonb;
  waiting text := null;
begin
  for j in select * from public.guide_jobs x where x.status = 'queued' order by x.created_at limit 200 for update skip locked loop
    exit when jsonb_array_length(result) >= greatest(least(coalesce(max_jobs, 5), 20), 1);
    problem := private.guide_job_problem(j);
    if problem like 'skip:%' then
      update public.guide_jobs set status = 'skipped', last_error = problem, done_at = now() where id = j.id;
      perform private.guide_log_line('guide', 'skipped', j.kind, j.id, j.target_profile_id, j.space_id, j.post_id, substr(problem, 6));
      update public.guide_log set guide_id = j.guide_id where id = (select max(l.id) from public.guide_log l where l.job_id = j.id);
      continue;
    elsif problem is not null then
      waiting := coalesce(waiting, substr(problem, 6));
      continue;
    end if;
    update public.guide_jobs set status = 'working', claimed_at = now(), attempts = attempts + 1 where id = j.id;
    result := result || jsonb_build_array(private.guide_job_context(j));
  end loop;
  return jsonb_build_object('jobs', result, 'waiting', waiting);
end $$;

-- The guide-chat Edge Function answers a member's message straight away: it claims that one chat job, only for the member
-- whose signed-in call asked (service role only).
create function public.guide_claim_chat(job bigint, member uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j public.guide_jobs; problem text;
begin
  select * into j from public.guide_jobs x where x.id = job and x.kind = 'chat' and x.target_profile_id = member and x.status = 'queued' for update skip locked;
  if j.id is null then return null; end if;
  problem := private.guide_job_problem(j);
  if problem like 'skip:%' then
    update public.guide_jobs set status = 'skipped', last_error = problem, done_at = now() where id = j.id;
    return jsonb_build_object('waiting', substr(problem, 6));
  elsif problem is not null then
    return jsonb_build_object('waiting', substr(problem, 6));
  end if;
  update public.guide_jobs set status = 'working', claimed_at = now(), attempts = attempts + 1 where id = j.id;
  return jsonb_build_object('job', private.guide_job_context(j));
end $$;

-- A direct message from a guide.
create function private.guide_send_dm(which uuid, target uuid, words text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare gid uuid := private.guide_profile_of(which); key text; conv uuid; msg uuid;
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
  update public.conversation_members set last_read_at = clock_timestamp() where conversation_id = conv and profile_id = gid;
  perform private.notify_link(target, 'message', gid, '/messages/' || conv::text);
  return msg;
end $$;
create or replace function private.guide_send_dm(target uuid, words text) returns uuid
language sql security definer set search_path = '' as $$
  select private.guide_send_dm(private.default_guide(), target, words)
$$;

-- Prices a call at the provider that made it: a guide with its own provider says so for this transaction.
create or replace function private.price_ai_usage() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := private.ai_current();
  p text := nullif(current_setting('ifc.ai_provider', true), '');
  ip numeric; op numeric;
  din bigint; dout bigint;
begin
  if p in ('anthropic', 'openai', 'gemini') then
    select case p when 'openai' then a.openai_input_price when 'gemini' then a.gemini_input_price else a.anthropic_input_price end,
           case p when 'openai' then a.openai_output_price when 'gemini' then a.gemini_output_price else a.anthropic_output_price end
      into ip, op from public.ai_settings a;
  else
    ip := (c->>'inputPrice')::numeric; op := (c->>'outputPrice')::numeric;
  end if;
  din := new.input_tokens - case when tg_op = 'UPDATE' then old.input_tokens else 0 end;
  dout := new.output_tokens - case when tg_op = 'UPDATE' then old.output_tokens else 0 end;
  new.cost_usd := case when tg_op = 'UPDATE' then old.cost_usd else 0 end + (greatest(din, 0) * ip + greatest(dout, 0) * op) / 1000000.0;
  return new;
end $$;

-- record_ai_usage for a guide with its own provider.
create function public.record_ai_usage(feature text, input_tokens int, output_tokens int, provider text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('ifc.ai_provider', coalesce(record_ai_usage.provider, ''), true);
  perform public.record_ai_usage(record_ai_usage.feature, record_ai_usage.input_tokens, record_ai_usage.output_tokens);
  perform set_config('ifc.ai_provider', '', true);
end $$;

create or replace function public.guide_store_output(job bigint, body text, input_tokens int default 0, output_tokens int default 0) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s public.guide_settings;
  g public.guides;
  j public.guide_jobs;
  problem text;
  words text := private.clean_rich_text(body);
  handles text[];
  problems text[];
  new_post uuid;
  conv uuid;
  log_action text;
begin
  select * into s from public.guide_settings;
  select * into j from public.guide_jobs x where x.id = job for update;
  if j.id is null then raise exception 'Job not found.'; end if;
  select * into g from public.guides x where x.id = j.guide_id;
  if j.status <> 'working' then return 'skipped: not claimed'; end if;
  -- Count the tokens whatever happens next, at the provider that wrote them.
  if coalesce(input_tokens, 0) > 0 or coalesce(output_tokens, 0) > 0 then
    perform set_config('ifc.ai_provider', coalesce(g.provider, ''), true);
    insert into public.ai_usage (day, feature, calls, input_tokens, output_tokens) values (current_date, 'guide', 1, greatest(input_tokens, 0), greatest(output_tokens, 0))
      on conflict (day, feature) do update set calls = public.ai_usage.calls + 1, input_tokens = public.ai_usage.input_tokens + excluded.input_tokens,
        output_tokens = public.ai_usage.output_tokens + excluded.output_tokens;
    perform set_config('ifc.ai_provider', '', true);
  end if;
  problem := private.guide_job_problem(j);
  if problem like 'skip:%' then
    update public.guide_jobs set status = 'skipped', last_error = problem, done_at = now() where id = j.id;
    perform private.guide_log_line('guide', 'skipped', j.kind, j.id, j.target_profile_id, j.space_id, j.post_id, substr(problem, 6));
    update public.guide_log set guide_id = g.id where id = (select max(l.id) from public.guide_log l where l.job_id = j.id);
    return 'skipped: ' || substr(problem, 6);
  elsif problem is not null then
    update public.guide_jobs set status = 'queued', claimed_at = null where id = j.id;
    return 'waiting: ' || substr(problem, 6);
  end if;
  words := regexp_replace(words, '\]\((/[A-Za-z0-9/_#?=&.-]*)\)', '](' || s.site_url || '\1)', 'g');
  select coalesce(array_agg(p.handle::text), '{}') into handles from jsonb_array_elements_text(coalesce(j.data->'mentionIds', '[]')) x
    join public.profiles p on p.id = x::uuid where private.guide_may_tag(p.id, g.id);
  problems := case private.guide_job_category(j.kind)
    when 'email' then private.guide_text_problems(words, 3000, 'Emails', s.site_url, '{}')
    when 'message' then private.guide_text_problems(words, 2000, 'Messages', s.site_url, '{}')
    when 'chat' then private.guide_text_problems(words, 2000, 'Messages', s.site_url, '{}')
    else private.guide_text_problems(words, case when j.post_id is null then 2000 else 1000 end, case when j.post_id is null then 'Posts' else 'Comments' end, s.site_url, handles) end;
  if cardinality(problems) > 0 then
    update public.guide_jobs set status = 'refused', last_error = left(problems[1], 300), done_at = now() where id = j.id;
    perform private.guide_log_line('guide', 'refused', j.kind, j.id, j.target_profile_id, j.space_id, j.post_id, problems[1]);
    update public.guide_log set guide_id = g.id where id = (select max(l.id) from public.guide_log l where l.job_id = j.id);
    return 'refused: ' || problems[1];
  end if;

  if j.kind in ('welcome', 'starter', 'space_welcome') or (j.kind = 'milestone' and j.post_id is null) then
    insert into public.posts (author_id, space_id, visibility, body) values (g.profile_id, j.space_id, 'space', words) returning id into new_post;
    perform private.guide_log_line('guide', 'post', j.kind, j.id, j.target_profile_id, j.space_id, new_post, words);
  elsif j.kind in ('nudge', 'reply', 'milestone', 'quiet') then
    insert into public.comments (post_id, author_id, body) values (j.post_id, g.profile_id, words);
    perform private.guide_log_line('guide', 'comment', j.kind, j.id, j.target_profile_id, j.space_id, j.post_id, words);
  elsif j.kind = 'introduction' then
    perform private.guide_send_dm(g.id, j.target_profile_id, words);
    perform private.guide_send_dm(g.id, j.other_profile_id, words);
    perform private.guide_log_line('guide', 'message', j.kind, j.id, j.target_profile_id, null, null, words);
    perform private.guide_log_line('guide', 'message', j.kind, j.id, j.other_profile_id, null, null, words);
  elsif j.kind = 'chat' then
    perform private.guide_send_dm(g.id, j.target_profile_id, words);
    perform private.guide_log_line('guide', 'chat', 'chat', j.id, j.target_profile_id, null, null, words);
  else
    perform private.queue_email(case j.kind when 'welcome_email' then 'guide_welcome' when 'checkin_email' then 'guide_checkin' else 'guide_note' end,
      j.target_profile_id, null, jsonb_build_object('message', words, 'guideName', (select p.display_name from public.profiles p where p.id = g.profile_id)));
    perform private.guide_log_line('guide', 'email', j.kind, j.id, j.target_profile_id, null, null, words);
  end if;
  update public.guide_log set guide_id = g.id where job_id = j.id and guide_id is distinct from g.id;
  update public.guide_jobs set status = 'done', done_at = now(), last_error = null where id = j.id;
  return 'done';
end $$;

-- 7. The Super Admin's side -----------------------------------------------------------------------------------------------

create function private.guide_json(g public.guides) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'isDefault', g.is_default, 'guideOn', g.guide_on, 'scope', g.scope, 'instructions', g.instructions,
    'tonePreset', g.tone_preset, 'personality', g.personality, 'provider', g.provider, 'model', g.model,
    'welcomeOn', g.welcome_on, 'introductionsOn', g.introductions_on, 'startersOn', g.starters_on, 'nudgesOn', g.nudges_on,
    'milestonesOn', g.milestones_on, 'repliesOn', g.replies_on, 'quietRepliesOn', g.quiet_replies_on, 'spaceWelcomeOn', g.space_welcome_on,
    'chatOn', g.chat_on, 'welcomeEmailOn', g.welcome_email_on, 'checkinEmailOn', g.checkin_email_on,
    'nudgeAfterHours', g.nudge_after_hours, 'quietAfterHours', g.quiet_after_hours, 'introductionsPerWeek', g.introductions_per_week,
    'startersPerWeek', g.starters_per_week, 'checkinAfterDays', g.checkin_after_days,
    'profileId', p.id, 'handle', p.handle, 'name', p.display_name, 'avatar', p.avatar, 'bio', coalesce(p.bio, ''),
    'spaceIds', coalesce((select jsonb_agg(a.space_id order by a.added_at) from public.guide_assignments a where a.guide_id = g.id), '[]'),
    'live', private.guide_is_live(g.id),
    'today', jsonb_build_object(
      'posts', (select count(*) from public.guide_log l where l.guide_id = g.id and l.action in ('post', 'comment') and l.at >= date_trunc('day', now())),
      'messages', (select count(*) from public.guide_log l where l.guide_id = g.id and l.action = 'message' and l.at >= date_trunc('day', now())),
      'chats', (select count(*) from public.guide_log l where l.guide_id = g.id and l.action = 'chat' and l.at >= date_trunc('day', now()))))
  from public.profiles p where p.id = g.profile_id
$$;

create function public.guides_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin sees the guides.'; end if;
  return coalesce((select jsonb_agg(private.guide_json(g) order by g.is_default desc, g.created_at) from public.guides g), '[]'::jsonb);
end $$;

-- Applies the per-guide keys of a settings object (the Super Admin's own checks happen in the callers).
create function private.apply_guide_patch(which uuid, settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.guides;
  nm text := nullif(btrim(settings->>'name'), '');
  sc text := settings->>'scope';
  prov text := case when settings ? 'provider' then nullif(btrim(settings->>'provider'), '') end;
  mdl text := case when settings ? 'model' and settings->>'model' is not null then nullif(btrim(settings->>'model'), '') end;
  sid uuid;
  personality_text text := case when settings ? 'personality' then btrim(coalesce(settings->>'personality', '')) when settings ? 'tone' then btrim(coalesce(settings->>'tone', '')) end;
begin
  select * into g from public.guides x where x.id = which;
  if g.id is null then raise exception 'That guide isn''t here.'; end if;
  if nm is not null and char_length(nm) not between 2 and 40 then raise exception 'Give the guide a name of 2 to 40 characters.'; end if;
  if char_length(coalesce(settings->>'instructions', '')) > 2000 then raise exception 'Keep the instructions to 2,000 characters.'; end if;
  if char_length(coalesce(personality_text, '')) > 500 then raise exception 'Keep the personality to 500 characters.'; end if;
  if char_length(coalesce(settings->>'bio', '')) > 300 then raise exception 'Keep the bio to 300 characters.'; end if;
  if private.claims_to_be_human(settings->>'instructions') or private.claims_to_be_human(personality_text) or private.claims_to_be_human(settings->>'bio') then
    raise exception 'A guide is always an AI. Its instructions, personality and bio can''t say it''s a person.';
  end if;
  if settings ? 'tonePreset' and settings->>'tonePreset' not in ('friendly', 'mentor', 'hype', 'calm', 'witty', 'custom') then raise exception 'Choose a tone.'; end if;
  if sc is not null and sc not in ('community', 'all_open', 'spaces', 'draft') then raise exception 'Choose where the guide acts.'; end if;
  if settings ? 'provider' then
    if prov is not null and prov not in ('anthropic', 'openai', 'gemini') then raise exception 'Choose Claude, Google Gemini or OpenAI, or the site''s provider.'; end if;
    if prov is null and mdl is not null then raise exception 'Choose a provider for that model.'; end if;
    if prov = 'anthropic' and coalesce(mdl, '') <> '' and mdl !~ '^claude-[a-z0-9.-]{3,60}$' then raise exception 'A Claude model name starts with claude-.'; end if;
    if prov = 'openai' and coalesce(mdl, '') <> '' and mdl !~ '^(gpt-|o[0-9])[a-z0-9.-]{1,60}$' then raise exception 'An OpenAI model name starts with gpt- (or o and a digit).'; end if;
    if prov = 'gemini' and coalesce(mdl, '') <> '' and mdl !~ '^gemini-[a-z0-9.-]{3,60}$' then raise exception 'A Gemini model name starts with gemini-.'; end if;
  end if;
  if settings ? 'spaceIds' then
    if exists (select 1 from jsonb_array_elements_text(settings->'spaceIds') x join public.spaces s on s.id = x::uuid where s.kind = 'lab') then
      raise exception 'The guide never acts in Indie Film Lab.';
    end if;
  end if;
  begin
    update public.guides set
      guide_on = coalesce((settings->>'guideOn')::boolean, guide_on),
      scope = coalesce(sc, scope),
      instructions = coalesce(settings->>'instructions', instructions),
      tone_preset = coalesce(settings->>'tonePreset', tone_preset),
      personality = coalesce(personality_text, personality),
      provider = case when settings ? 'provider' then prov else provider end,
      model = case when settings ? 'provider' then (case when prov is null then null else mdl end) else model end,
      welcome_on = coalesce((settings->>'welcomeOn')::boolean, welcome_on),
      introductions_on = coalesce((settings->>'introductionsOn')::boolean, introductions_on),
      starters_on = coalesce((settings->>'startersOn')::boolean, starters_on),
      nudges_on = coalesce((settings->>'nudgesOn')::boolean, nudges_on),
      milestones_on = coalesce((settings->>'milestonesOn')::boolean, milestones_on),
      replies_on = coalesce((settings->>'repliesOn')::boolean, replies_on),
      quiet_replies_on = coalesce((settings->>'quietRepliesOn')::boolean, quiet_replies_on),
      space_welcome_on = coalesce((settings->>'spaceWelcomeOn')::boolean, space_welcome_on),
      chat_on = coalesce((settings->>'chatOn')::boolean, chat_on),
      welcome_email_on = coalesce((settings->>'welcomeEmailOn')::boolean, welcome_email_on),
      checkin_email_on = coalesce((settings->>'checkinEmailOn')::boolean, checkin_email_on),
      nudge_after_hours = coalesce((settings->>'nudgeAfterHours')::int, nudge_after_hours),
      quiet_after_hours = coalesce((settings->>'quietAfterHours')::int, quiet_after_hours),
      introductions_per_week = coalesce((settings->>'introductionsPerWeek')::int, introductions_per_week),
      starters_per_week = coalesce((settings->>'startersPerWeek')::int, starters_per_week),
      checkin_after_days = coalesce((settings->>'checkinAfterDays')::int, checkin_after_days),
      updated_at = now(), updated_by = auth.uid()
    where id = which;
  exception when check_violation then
    raise exception 'One of those settings is outside what''s allowed. A custom tone needs a personality.';
  end;
  if nm is not null then update public.profiles set display_name = nm where id = g.profile_id; end if;
  if settings ? 'bio' then update public.profiles set bio = nullif(btrim(settings->>'bio'), '') where id = g.profile_id; end if;
  if settings ? 'avatar' then
    if settings->'avatar' <> 'null'::jsonb then perform private.raise_problems(array_remove(array[private.picture_problem(settings->'avatar')], null)); end if;
    update public.profiles set avatar = nullif(settings->'avatar', 'null'::jsonb) where id = g.profile_id;
  end if;
  if settings ? 'spaceIds' then
    delete from public.guide_assignments where guide_id = which;
    for sid in select x::uuid from jsonb_array_elements_text(settings->'spaceIds') x loop
      insert into public.guide_assignments (guide_id, space_id) select which, sid
        where exists (select 1 from public.spaces s where s.id = sid and s.trashed_at is null) on conflict do nothing;
    end loop;
  end if;
  -- Only given Spaces, and none given: a draft.
  update public.guides x set scope = 'draft' where x.id = which and x.scope = 'spaces'
    and not exists (select 1 from public.guide_assignments a where a.guide_id = x.id);
end $$;

-- Make a guide (guide = null) or change one. Returns its id.
create function public.save_guide(guide uuid, settings jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare which uuid := guide; before_row jsonb; account uuid; nm text := nullif(btrim(settings->>'name'), '');
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin makes and changes guides.'; end if;
  if which is null then
    if nm is null or char_length(nm) not between 2 and 40 then raise exception 'Give the guide a name of 2 to 40 characters.'; end if;
    if (select count(*) from public.guides) >= 50 then raise exception 'That''s 50 guides, the most there can be.'; end if;
    account := gen_random_uuid();
    perform private.create_guide_account(account, nm,
      'guide-' || coalesce(nullif(left(regexp_replace(regexp_replace(lower(nm), '[^a-z0-9]+', '-', 'g'), '(^-+|-+$)', '', 'g'), 20), ''), 'ai'));
    insert into public.guides (profile_id, scope) values (account, 'draft') returning id into which;
    perform private.apply_guide_patch(which, settings);
    perform private.write_audit_about('ai', 'Made an AI guide', null, null, null, (select private.guide_json(g) - 'today' - 'live' from public.guides g where g.id = which));
  else
    select private.guide_json(g) - 'today' - 'live' into before_row from public.guides g where g.id = which;
    if before_row is null then raise exception 'That guide isn''t here.'; end if;
    perform private.apply_guide_patch(which, settings);
    perform private.write_audit_about('ai', 'Changed an AI guide''s settings', null, null, before_row,
      (select private.guide_json(g) - 'today' - 'live' from public.guides g where g.id = which));
  end if;
  return which;
end $$;

create or replace function public.guide_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.guide_settings; gp public.profiles; today timestamptz := date_trunc('day', now());
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sees the guide''s settings.'; end if;
  select * into s from public.guide_settings;
  select * into gp from public.profiles p where p.id = private.guide_id();
  return jsonb_build_object(
    'settings', to_jsonb(s) - 'id' - 'guide_profile_id' - 'updated_by',
    'guide', jsonb_build_object('id', gp.id, 'handle', gp.handle, 'displayName', gp.display_name, 'avatar', gp.avatar),
    'spaceIds', coalesce((select jsonb_agg(a.space_id) from public.guide_assignments a where a.guide_id = private.default_guide()), '[]'),
    'today', jsonb_build_object(
      'posts', (select count(*) from public.guide_log l where l.feature = 'guide' and l.action in ('post', 'comment') and l.at >= today),
      'messages', (select count(*) from public.guide_log l where l.feature = 'guide' and l.action = 'message' and l.at >= today),
      'emails', (select count(*) from public.guide_log l where l.feature = 'guide' and l.action = 'email' and l.at >= today),
      'chats', (select count(*) from public.guide_log l where l.feature = 'guide' and l.action = 'chat' and l.at >= today)),
    'queued', (select count(*) from public.guide_jobs j where j.status = 'queued'),
    'spendThisMonth', round(private.ai_spend_this_month(), 2));
end $$;

-- The settings every guide shares (the master switch, caps, spend limit, emails, chats). Per-guide keys still reach the
-- default guide, as before.
create or replace function public.save_guide_settings(settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare before_row jsonb; s public.guide_settings;
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin changes the guide''s settings.'; end if;
  if settings ? 'spaceIds' and exists (select 1 from jsonb_array_elements_text(settings->'spaceIds') x join public.spaces sp on sp.id = x::uuid where sp.kind = 'lab') then
    raise exception 'The guide never acts in Indie Film Lab.';
  end if;
  select * into s from public.guide_settings;
  before_row := (to_jsonb(s) - 'updated_at' - 'updated_by' - 'id') || jsonb_build_object('defaultGuide', (select private.guide_json(g) - 'today' - 'live' from public.guides g where g.is_default));
  begin
    update public.guide_settings set
      guide_on = coalesce((settings->>'guideOn')::boolean, guide_on),
      daily_post_cap = coalesce((settings->>'dailyPostCap')::int, daily_post_cap),
      daily_message_cap = coalesce((settings->>'dailyMessageCap')::int, daily_message_cap),
      daily_email_cap = coalesce((settings->>'dailyEmailCap')::int, daily_email_cap),
      member_message_week_cap = coalesce((settings->>'memberMessageWeekCap')::int, member_message_week_cap),
      member_email_week_cap = coalesce((settings->>'memberEmailWeekCap')::int, member_email_week_cap),
      member_email_month_cap = coalesce((settings->>'memberEmailMonthCap')::int, member_email_month_cap),
      emails_on = coalesce((settings->>'emailsOn')::boolean, emails_on),
      monthly_spend_limit_usd = coalesce((settings->>'monthlySpendLimitUsd')::numeric, monthly_spend_limit_usd),
      model = coalesce(nullif(btrim(settings->>'model'), ''), model),
      chat_daily_limit = coalesce((settings->>'chatDailyLimit')::int, chat_daily_limit),
      chat_retention_days = coalesce((settings->>'chatRetentionDays')::int, chat_retention_days),
      updated_at = now(), updated_by = auth.uid();
  exception when check_violation then raise exception 'One of those settings is outside what''s allowed.';
  end;
  perform private.apply_guide_patch(private.default_guide(), settings - 'guideOn' - 'model');
  perform private.write_audit_about('ai', 'Changed the AI guide''s settings', null, null, before_row,
    (select to_jsonb(x) - 'updated_at' - 'updated_by' - 'id' from public.guide_settings x)
      || jsonb_build_object('defaultGuide', (select private.guide_json(g) - 'today' - 'live' from public.guides g where g.is_default)));
end $$;

-- The log for Admin, with which guide wrote each line.
create function public.guide_log_lines(max_lines int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin reads the guide log.'; end if;
  return coalesce((select jsonb_agg(x.j order by x.at desc) from (
    select l.at, jsonb_build_object('id', l.id, 'at', l.at, 'feature', l.feature, 'action', l.action, 'trigger', l.trigger_kind, 'summary', l.summary,
      'guide', (select jsonb_build_object('id', g.id, 'name', p.display_name, 'handle', p.handle) from public.guides g join public.profiles p on p.id = g.profile_id where g.id = l.guide_id),
      'member', (select jsonb_build_object('id', p.id, 'handle', p.handle, 'displayName', p.display_name, 'avatar', p.avatar) from public.profiles p where p.id = l.target_profile_id)) j
    from public.guide_log l order by l.at desc limit greatest(least(coalesce(max_lines, 100), 500), 1)) x), '[]'::jsonb);
end $$;

-- 8. Guide profiles and chats ----------------------------------------------------------------------------------------------

-- A member may write to a guide when every guide switch, this guide's own and its chat switch are on.
create function private.guide_chat_open(guide_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.guides g where g.profile_id = guide_profile and g.chat_on and private.guide_is_live(g.id))
$$;

-- Messages the member sent to any guide today.
create function private.guide_chats_today(member uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.direct_messages d
  where d.sender_id = member and d.created_at >= date_trunc('day', now())
    and exists (select 1 from public.conversation_members m join public.guides g on g.profile_id = m.profile_id where m.conversation_id = d.conversation_id)
$$;

-- A guide's page, for members only (visitors see nothing): its name, picture, bio, the Spaces it's active in that the
-- viewer can see, and its recent posts the viewer can read.
create function public.guide_profile(handle text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); g public.guides; p public.profiles;
begin
  if me is null or not private.is_active_member(me) then return null; end if;
  select * into p from public.profiles x where x.handle = lower(regexp_replace(coalesce(guide_profile.handle, ''), '^@', '')) and x.is_ai;
  select * into g from public.guides x where x.profile_id = p.id;
  if g.id is null then return null; end if;
  return jsonb_build_object(
    'profileId', p.id, 'guideId', g.id, 'handle', p.handle, 'displayName', p.display_name, 'avatar', p.avatar, 'bio', coalesce(p.bio, ''),
    'tonePreset', g.tone_preset, 'live', private.guide_is_live(g.id), 'chatOpen', private.guide_chat_open(p.id),
    'spaces', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug) order by s.kind desc, s.name)
      from public.spaces s where private.guide_acts_in(g.id, s.id) and private.can_see_space(s.id)), '[]'),
    'recentPosts', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'body', left(x.body, 400), 'createdAt', x.created_at,
        'space', jsonb_build_object('name', s.name, 'slug', s.slug)) order by x.created_at desc)
      from (select * from public.posts q where q.author_id = p.id and q.hidden_at is null and q.trashed_at is null
              and q.space_id is not null and private.can_see_space(q.space_id) order by q.created_at desc limit 5) x
      join public.spaces s on s.id = x.space_id), '[]'));
end $$;

-- Where the member stands with guide chats today (for the chat's notes).
create function public.guide_chat_status(guide_profile uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); s public.guide_settings;
begin
  if me is null or not private.is_active_member(me) then return null; end if;
  select * into s from public.guide_settings;
  return jsonb_build_object('open', private.guide_chat_open(guide_profile), 'usedToday', private.guide_chats_today(me), 'dailyLimit', s.chat_daily_limit,
    'overSpendLimit', private.ai_spend_this_month() >= s.monthly_spend_limit_usd);
end $$;

-- A member writes to a guide. The guide's reply comes from the AI provider (the guide-chat function, or the scheduled one).
-- Answers {status: sent | off | limit | spend_limit, conversationId, jobId}.
create function public.guide_chat_send(guide_profile uuid, body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.guide_settings;
  g public.guides;
  words text := btrim(coalesce(body, ''));
  key text; conv uuid; msg uuid; job_id bigint;
begin
  if me is null then raise exception 'Sign in to chat with a guide.'; end if;
  if not private.is_active_member(me) or private.is_ai_account(me) then raise exception 'Your account can''t chat right now.'; end if;
  if private.module_access_for(me, 'messages') <> 'full' then raise exception 'Messages aren''t part of your membership.'; end if;
  select * into g from public.guides x where x.profile_id = guide_profile;
  if g.id is null then raise exception 'That guide isn''t here.'; end if;
  if char_length(words) = 0 then raise exception 'Write a message first.'; end if;
  if char_length(words) > 2000 then raise exception 'Keep a message to 2,000 characters.'; end if;
  if private.blocked_between(me, guide_profile) then raise exception 'You blocked this guide. Unblock it in Settings to chat.'; end if;
  select * into s from public.guide_settings;
  if not private.guide_chat_open(guide_profile) then return jsonb_build_object('status', 'off'); end if;
  if private.guide_chats_today(me) >= s.chat_daily_limit then return jsonb_build_object('status', 'limit'); end if;
  if private.ai_spend_this_month() >= s.monthly_spend_limit_usd then return jsonb_build_object('status', 'spend_limit'); end if;
  if (select count(*) from public.direct_messages d where d.sender_id = me and d.created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'You''re sending messages very fast. Wait a few minutes and try again.';
  end if;
  key := least(me::text, guide_profile::text) || ':' || greatest(me::text, guide_profile::text);
  select c.id into conv from public.conversations c where c.pair_key = key;
  if conv is null then
    insert into public.conversations (pair_key) values (key) returning id into conv;
    insert into public.conversation_members (conversation_id, profile_id, last_read_at) values (conv, me, now()), (conv, guide_profile, now());
  end if;
  insert into public.direct_messages (conversation_id, sender_id, body) values (conv, me, words) returning id into msg;
  update public.conversations set last_message_at = now() where id = conv;
  update public.conversation_members set hidden_at = null where conversation_id = conv;
  update public.conversation_members set last_read_at = clock_timestamp() where conversation_id = conv;
  insert into public.guide_jobs (guide_id, kind, dedupe_key, target_profile_id, data)
    values (g.id, 'chat', 'chat:' || msg::text, me, jsonb_build_object('conversationId', conv, 'messageId', msg))
    returning id into job_id;
  return jsonb_build_object('status', 'sent', 'conversationId', conv, 'jobId', job_id);
end $$;

-- "Download my data": your chats with guides.
create function public.my_guide_chats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('guide', p.display_name, 'at', d.created_at,
      'from', case when d.sender_id = auth.uid() then 'you' else 'guide' end, 'body', d.body) order by d.created_at), '[]'::jsonb)
  from public.conversation_members mine
  join public.conversation_members other on other.conversation_id = mine.conversation_id and other.profile_id <> mine.profile_id
  join public.guides g on g.profile_id = other.profile_id
  join public.profiles p on p.id = g.profile_id
  join public.direct_messages d on d.conversation_id = mine.conversation_id and d.hidden_at is null
  where mine.profile_id = auth.uid() and auth.uid() is not null
$$;

-- Your conversations, as in milestone 9, now saying which are with an AI guide; you can write to a guide while its chat is open.
create or replace function public.my_conversations(include_archived boolean default false) returns table (
  conversation_id uuid, member jsonb, last_body text, last_sender uuid, last_message_at timestamptz, unread int, archived boolean, can_reply boolean)
language sql stable security definer set search_path = '' as $$
  select c.id,
    jsonb_build_object('id', p.id, 'handle', p.handle, 'displayName', p.display_name, 'avatar', p.avatar, 'isAi', p.is_ai),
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
    and p.trashed_at is null and not private.blocked_between(auth.uid(), p.id)
  order by c.last_message_at desc
  limit 200
$$;

-- Deleting an account deletes its chats with guides (the guides' replies too).
create function private.forget_guide_chats() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    delete from public.conversations c where exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.profile_id = new.id)
      and exists (select 1 from public.conversation_members m join public.guides g on g.profile_id = m.profile_id where m.conversation_id = c.id);
  end if;
  return new;
end $$;
create trigger forget_guide_chats after update of deleted_at on public.profiles for each row execute function private.forget_guide_chats();

-- 9. Grants ------------------------------------------------------------------------------------------------------------------

revoke all on public.guides, public.guide_assignments from anon, authenticated, service_role;
grant all on public.guides, public.guide_assignments to service_role;

grant execute on function private.guide_acts_in(uuid, uuid), private.default_guide() to anon, authenticated, service_role;
revoke execute on function private.create_guide_account(uuid, text, text), private.refuse_lab_assignment(), private.guide_must_be_ai(),
  private.guide_profile_of(uuid), private.guide_is_live(uuid), private.guide_may_tag(uuid, uuid), private.guide_may_message(uuid, uuid),
  private.guide_home_space(uuid, uuid), private.community_guide_for(uuid), private.mentioned_guides(text), private.guide_job_context(public.guide_jobs),
  private.guide_send_dm(uuid, uuid, text), private.guide_json(public.guides), private.apply_guide_patch(uuid, jsonb), private.guide_chat_open(uuid),
  private.guide_chats_today(uuid), private.forget_guide_chats()
  from public, anon, authenticated;

revoke execute on function public.guide_claim_chat(bigint, uuid), public.record_ai_usage(text, int, int, text), public.guides_admin(),
  public.save_guide(uuid, jsonb), public.guide_log_lines(int), public.guide_profile(text), public.guide_chat_status(uuid),
  public.guide_chat_send(uuid, text), public.my_guide_chats()
  from public, anon, authenticated;
grant execute on function public.guide_claim_chat(bigint, uuid), public.record_ai_usage(text, int, int, text) to service_role;
grant execute on function public.guides_admin(), public.save_guide(uuid, jsonb), public.guide_log_lines(int), public.guide_profile(text),
  public.guide_chat_status(uuid), public.guide_chat_send(uuid, text), public.my_guide_chats() to authenticated;
