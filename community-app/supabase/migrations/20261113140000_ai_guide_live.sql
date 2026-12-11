-- Phase 2, milestone 9b: the AI Community Guide, guide emails and Live (plan section 2l, items 1, 3, 11 and 12).
--
--   1. The AI Community Guide is an account (profiles.is_ai, milestone 5) with no platform role, no Space memberships
--      and no powers. It is left out of member counts, the member directory, Actors & Crew and "members near you".
--      The Super Admin sets its name, picture, tone, Spaces (the Lounge by default), each behaviour, the site-wide
--      daily caps, the per-member caps, a monthly spend limit and the off switch (off until Joey turns it on).
--   2. Who it welcomes, introduces, nudges or celebrates is chosen here by rules, from what members chose to share
--      (roles, and the city when "Show my location" is on). The work waits in guide_jobs. The community-guide Edge
--      Function claims jobs, asks Claude for the words only, and hands them back to guide_store_output(), which checks
--      the caps, the member's switches and the words again (rich text rules, site links only, only the @handles the
--      rules picked) before anything is posted, sent or queued. Every step is in guide_log, which the Super Admin reads.
--   3. Members' switches (Settings, Community guide): let the guide mention me, introduce me, message me, email me.
--      "Who can tag me" and "Who can message me" apply to the guide as to anyone. One-click unsubscribe turns the
--      email switch off.
--   4. Guide emails (welcome a day after verifying, a check-in after 30 days away, a note the Super Admin asks for) go
--      into the email outbox (Resend not connected yet): at most 1 per member a week and 3 a month by default.
--   5. AI use is counted with an estimated cost (both the guide and the support helper), and the guide stops at the
--      monthly spend limit.
--   6. Live, embedded: the Super Admin, community moderators and a Space's moderators (in their own Spaces) paste a
--      YouTube, Facebook, Twitch, Vimeo or StreamYard link (a player) or a Zoom, Riverside or Google Meet link (a "Join
--      live" button). The link is checked against the fixed list here and only people who can see the Space, are
--      signed in and have the Live module's tier read it. Space members get a "Live now" notification under their
--      settings. The watch page has a chat and a questions box. On end, the replay link goes into that Space's
--      Resource library.
--   7. Live from the camera: kind 'camera' on Cloudflare Stream Live (the default) or Agora (the Super Admin can
--      switch), off until the Super Admin switches it on. Who may host it (a setting), a minutes counter, a monthly
--      ceiling that refuses new sessions, and a replay retention setting (default: keep everything). The pass and the
--      provider's stream details stay server-side (live-pass function); a replay is a Cloudflare Stream video that only
--      people who can watch the session can play.
--
-- Hard rules kept: the AI never approves Lab applications, changes tiers, roles, settings or modules, hides or deletes
-- anything; it never reads or posts in the Lab, private Spaces it isn't in, or anyone's direct messages; Lab decisions
-- are never announced. Deleting an account removes the guide log and jobs about that person.
-- Undo: supabase/rollbacks/20261113140000_ai_guide_live.down.sql

alter type public.audit_area add value if not exists 'ai';
alter type public.audit_area add value if not exists 'live';

-- 0. Modules, notifications, emails, settings ---------------------------------------------------------------------

insert into public.community_modules (id, enabled) values ('live', true) on conflict (id) do nothing;
-- Plan section 2i: Aspiring Storyteller and up watch Live; below that it's locked with an upgrade prompt.
insert into public.module_access (module_id, rule) values ('live', '{"kind":"min","tier":"storyteller","below":"locked"}'::jsonb)
  on conflict (module_id) do nothing;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted',
  'event_update', 'waitlist_spot', 'answer', 'best_answer', 'listing_contact', 'space_post',
  'message', 'application', 'application_update', 'join_request', 'join_answer', 'film_feedback', 'film_review', 'film_award',
  'live_now'));

alter table public.email_outbox drop constraint email_outbox_template_check;
alter table public.email_outbox add constraint email_outbox_template_check check (template in (
  'lab_received', 'lab_approved', 'lab_declined', 'lab_info_requested', 'trial_ending', 'payment_failed',
  'member_invite', 'bug_report', 'support_person', 'health_alert', 'weekly_digest',
  'guide_welcome', 'guide_checkin', 'guide_note'));

alter table public.account_settings
  add column notify_live boolean not null default true,
  add column guide_mention boolean not null default true,
  add column guide_introduce boolean not null default true,
  add column guide_message boolean not null default true,
  add column guide_email boolean not null default true;

create or replace function private.wants_notice(recipient uuid, what text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case what
      when 'mention' then s.notify_mentions
      when 'reply' then s.notify_comments
      when 'answer' then s.notify_comments
      when 'best_answer' then s.notify_comments
      when 'film_feedback' then s.notify_comments
      when 'event_update' then s.notify_events
      when 'waitlist_spot' then s.notify_events
      when 'space_post' then s.notify_space_activity
      when 'message' then s.notify_messages
      when 'live_now' then s.notify_live
      else true
    end
    from public.account_settings s where s.profile_id = recipient), true)
$$;

-- 1. AI accounts hold no Space membership and moderate nothing ------------------------------------------------------

create function private.refuse_ai_space_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_ai_account(new.profile_id) then raise exception 'AI accounts don''t join or moderate Spaces.'; end if;
  return new;
end $$;
create trigger refuse_ai_space_role before insert or update on public.space_members for each row execute function private.refuse_ai_space_role();
create trigger refuse_ai_space_role before insert or update on public.space_moderators for each row execute function private.refuse_ai_space_role();

-- Cards carry the AI mark, so its name always shows with the "AI" badge. Visitors see the guide nowhere, but the
-- column is readable with the rest of a card.
create or replace function private.member_card(p public.profiles) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar,
      'platform_role', p.platform_role, 'is_ai', p.is_ai,
      'profile_roles', coalesce((select jsonb_agg(jsonb_build_object('role_id', pr.role_id, 'rank', pr.rank, 'display_label', pr.display_label) order by pr.rank)
        from public.profile_roles pr where pr.profile_id = p.id), '[]'))
    || case when private.sees_full_profile(p.id) then jsonb_build_object('location', p.location, 'pronouns', p.pronouns,
         'open_to_collaborate', p.open_to_collaborate, 'created_at', p.created_at) else '{}'::jsonb end
$$;
grant select (is_ai) on public.profiles to anon;

-- The member directory leaves AI accounts out (find_members as milestone 7 left it, plus "not p.is_ai").
create or replace function public.find_members(role text default null, category text default null, department text default null,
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

-- 2. The guide account and its settings -----------------------------------------------------------------------------

-- The guide has a sign-in record with no email and no password, so nobody can sign in as it. The sign-up trigger makes
-- its profile; it is then marked AI and taken out of the Lounge's member list (AI accounts hold no memberships).
insert into auth.users (id, email, raw_user_meta_data)
  values ('a1de0000-0000-4000-8000-000000000001', null, '{"display_name": "Community guide", "handle": "guide"}'::jsonb)
  on conflict (id) do nothing;
-- Hosted Supabase Auth reads these as plain text and stumbles on empty (null) values when it lists users, so fill
-- the ones this project has. The account has no email or password, so nobody can sign in as it.
do $$
declare c text;
begin
  for c in select column_name from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and data_type in ('character varying', 'text')
      and column_name in ('confirmation_token', 'recovery_token', 'email_change_token_new', 'email_change',
        'email_change_token_current', 'phone_change', 'phone_change_token', 'reauthentication_token')
  loop
    execute format('update auth.users set %I = coalesce(%I, '''') where id = %L', c, c, 'a1de0000-0000-4000-8000-000000000001');
  end loop;
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'aud') then
    execute $q$update auth.users set aud = coalesce(aud, 'authenticated'), role = coalesce(role, 'authenticated'),
      instance_id = coalesce(instance_id, '00000000-0000-0000-0000-000000000000')
      where id = 'a1de0000-0000-4000-8000-000000000001'$q$;
  end if;
end $$;
delete from public.space_members where profile_id = 'a1de0000-0000-4000-8000-000000000001';
update public.profiles set is_ai = true, bio = 'The Collective''s AI community guide. It welcomes newcomers, introduces members and nudges unanswered questions. It is an AI and has no powers.'
  where id = 'a1de0000-0000-4000-8000-000000000001';
update public.account_settings set who_can_message = 'nobody', email_digest = 'off', guide_email = false
  where profile_id = 'a1de0000-0000-4000-8000-000000000001';

create table public.guide_settings (
  id boolean primary key default true check (id),
  guide_profile_id uuid not null references public.profiles (id),
  -- The site-wide off switch. Off until Joey turns it on.
  guide_on boolean not null default false,
  tone text not null default 'Warm, encouraging and brief. Never pushy.' check (char_length(tone) between 1 and 300),
  welcome_on boolean not null default true,
  introductions_on boolean not null default true,
  starters_on boolean not null default true,
  nudges_on boolean not null default true,
  milestones_on boolean not null default true,
  replies_on boolean not null default true,
  nudge_after_hours int not null default 24 check (nudge_after_hours between 1 and 168),
  introductions_per_week int not null default 5 check (introductions_per_week between 0 and 100),
  starters_per_week int not null default 3 check (starters_per_week between 0 and 21),
  -- Site-wide, per day.
  daily_post_cap int not null default 20 check (daily_post_cap between 0 and 500),
  daily_message_cap int not null default 20 check (daily_message_cap between 0 and 500),
  daily_email_cap int not null default 50 check (daily_email_cap between 0 and 5000),
  -- Per member.
  member_message_week_cap int not null default 1 check (member_message_week_cap between 0 and 20),
  member_email_week_cap int not null default 1 check (member_email_week_cap between 0 and 7),
  member_email_month_cap int not null default 3 check (member_email_month_cap between 0 and 31),
  -- Guide emails: the site-wide switch and each trigger.
  emails_on boolean not null default true,
  welcome_email_on boolean not null default true,
  checkin_email_on boolean not null default true,
  checkin_after_days int not null default 30 check (checkin_after_days between 7 and 365),
  -- The Claude key's monthly spend limit in US dollars (estimated from tokens, guide and support helper together).
  monthly_spend_limit_usd numeric(8, 2) not null default 20.00 check (monthly_spend_limit_usd between 0 and 10000),
  -- Same style and default as support_settings.model; each feature keeps its own so the two can differ later.
  model text not null default 'claude-haiku-5-5' check (model ~ '^claude-[a-z0-9.-]{3,60}$'),
  -- The community's address: the guide may only link here.
  site_url text not null default 'https://community.theindiefilmcollective.org' check (site_url ~ '^https://[a-z0-9.-]+(:[0-9]+)?$'),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.guide_settings (guide_profile_id) values ('a1de0000-0000-4000-8000-000000000001');

-- The Spaces the guide acts in. The Lounge to start with.
create table public.guide_spaces (
  space_id uuid primary key references public.spaces (id) on delete cascade,
  added_at timestamptz not null default now()
);
insert into public.guide_spaces (space_id) select id from public.spaces where kind = 'lounge';

alter table public.guide_settings enable row level security;
alter table public.guide_spaces enable row level security;
create policy "the Super Admin reads the guide settings" on public.guide_settings for select using (private.is_super_admin());
create policy "members see where the guide is active" on public.guide_spaces for select using (auth.uid() is not null and private.can_see_space(space_id));

create function private.guide_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select g.guide_profile_id from public.guide_settings g
$$;

create function private.is_guide_space(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.guide_spaces g join public.spaces s on s.id = g.space_id
    where g.space_id = space and s.trashed_at is null and s.kind <> 'lab')
$$;

-- A member the rules may consider: active, not AI.
create function private.guide_can_consider(who uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = who and p.deleted_at is null and p.trashed_at is null and not p.is_ai)
$$;

-- "Let the guide mention me" plus "Who can tag me": people I share a Space with means a Space the guide is in (not the
-- Lounge).
create function private.guide_may_tag(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.guide_can_consider(target) and coalesce((
    select s.guide_mention and case s.who_can_tag
      when 'everyone' then true
      when 'nobody' then false
      else exists (select 1 from public.space_members m join public.guide_spaces g on g.space_id = m.space_id
        join public.spaces sp on sp.id = m.space_id where m.profile_id = target and sp.kind <> 'lounge')
    end from public.account_settings s where s.profile_id = target), false)
$$;

-- "Let the guide message me" plus "Who can message me" (the guide shares every Space it is in) and blocks.
create function private.guide_may_message(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.guide_can_consider(target) and not private.blocked_between(target, private.guide_id()) and coalesce((
    select s.guide_message and case s.who_can_message
      when 'everyone' then true
      when 'nobody' then false
      else exists (select 1 from public.space_members m join public.guide_spaces g on g.space_id = m.space_id where m.profile_id = target)
    end from public.account_settings s where s.profile_id = target), false)
$$;

create function private.guide_may_email(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.guide_can_consider(target) and coalesce((select s.guide_email from public.account_settings s where s.profile_id = target), false)
$$;

-- 3. The guide log, the job queue and unsubscribe links -------------------------------------------------------------

create table public.guide_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  feature text not null check (feature in ('guide', 'support')),
  action text not null check (action in ('post', 'comment', 'message', 'email', 'support_reply', 'skipped', 'refused', 'failed', 'note_requested')),
  trigger_kind text not null default '' check (char_length(trigger_kind) <= 40),
  job_id bigint,
  target_profile_id uuid references public.profiles (id) on delete cascade,
  space_id uuid references public.spaces (id) on delete set null,
  post_id uuid references public.posts (id) on delete set null,
  summary text not null default '' check (char_length(summary) <= 300)
);
create index guide_log_newest on public.guide_log (at desc);
create index guide_log_by_member on public.guide_log (target_profile_id, at desc);
create index guide_log_by_action on public.guide_log (action, at);

create table public.guide_jobs (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('welcome', 'introduction', 'starter', 'nudge', 'milestone', 'reply', 'welcome_email', 'checkin_email', 'note_email')),
  status text not null default 'queued' check (status in ('queued', 'working', 'done', 'skipped', 'failed', 'refused')),
  -- Never the same job twice: welcome:<member>, intro:<a>:<b>, nudge:<post>, ...
  dedupe_key text not null unique check (char_length(dedupe_key) <= 200),
  target_profile_id uuid references public.profiles (id) on delete cascade,
  other_profile_id uuid references public.profiles (id) on delete cascade,
  space_id uuid references public.spaces (id) on delete cascade,
  post_id uuid references public.posts (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  -- What the rules chose: the members it may mention (by id), people and Spaces to suggest, the milestone, the note.
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  requested_by uuid references public.profiles (id) on delete set null,
  attempts int not null default 0,
  last_error text check (char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  done_at timestamptz
);
create index guide_jobs_queue on public.guide_jobs (status, created_at);
create index guide_jobs_by_target on public.guide_jobs (target_profile_id);

create table public.guide_unsubscribes (
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.guide_log enable row level security;
alter table public.guide_jobs enable row level security;
alter table public.guide_unsubscribes enable row level security;
create policy "the Super Admin reads the guide log" on public.guide_log for select using (private.is_super_admin());
create policy "the Super Admin sees the guide's queue" on public.guide_jobs for select using (private.is_super_admin());
-- guide_unsubscribes: no reading rule on purpose (server only).

create function private.guide_log_line(feature text, action text, trigger_kind text, job bigint, target uuid, space uuid, post uuid, summary text)
returns void language sql security definer set search_path = '' as $$
  insert into public.guide_log (feature, action, trigger_kind, job_id, target_profile_id, space_id, post_id, summary)
  values (feature, action, coalesce(trigger_kind, ''), job, target, space, post, left(regexp_replace(coalesce(summary, ''), '\s+', ' ', 'g'), 300))
$$;

-- The support helper's answers go in the same log (milestone 7's helper writes support_messages; nothing else changes).
create function private.log_support_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.author_kind = 'helper' then
    perform private.guide_log_line('support', 'support_reply', 'support_chat', null,
      (select c.member_id from public.support_conversations c where c.id = new.conversation_id), null, null, new.body);
  end if;
  return null;
end $$;
create trigger log_support_reply after insert on public.support_messages for each row execute function private.log_support_reply();

-- 4. AI use with an estimated cost ------------------------------------------------------------------------------------

alter table public.ai_usage drop constraint ai_usage_feature_check;
alter table public.ai_usage add constraint ai_usage_feature_check check (feature in ('support', 'guide'));
alter table public.ai_usage add column cost_usd numeric(12, 6) not null default 0;

-- US dollars per million tokens, input and output (Anthropic's list prices on 2026-11-13; recheck before launch).
-- An unknown model is priced like Sonnet, so the spend limit errs on the safe side.
create function private.model_price(model text) returns numeric[]
language sql immutable set search_path = '' as $$
  select case
    when model like 'claude-haiku-5-5%' then array[0.10, 0.50]::numeric[]
    when model like 'claude-haiku-4-5%' then array[1.00, 5.00]::numeric[]
    when model like 'claude-sonnet-5%' then array[2.00, 10.00]::numeric[]
    when model like 'claude-opus-5-5%' then array[4.00, 20.00]::numeric[]
    else array[3.00, 15.00]::numeric[] end
$$;

create function private.price_ai_usage() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m text; p numeric[]; din bigint; dout bigint;
begin
  m := case new.feature when 'guide' then (select g.model from public.guide_settings g) else (select s.model from public.support_settings s) end;
  p := private.model_price(coalesce(m, ''));
  din := new.input_tokens - case when tg_op = 'UPDATE' then old.input_tokens else 0 end;
  dout := new.output_tokens - case when tg_op = 'UPDATE' then old.output_tokens else 0 end;
  new.cost_usd := case when tg_op = 'UPDATE' then old.cost_usd else 0 end + (greatest(din, 0) * p[1] + greatest(dout, 0) * p[2]) / 1000000.0;
  return new;
end $$;
create trigger price_ai_usage before insert or update of input_tokens, output_tokens on public.ai_usage for each row execute function private.price_ai_usage();

create function private.ai_spend_this_month() returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(u.cost_usd), 0) from public.ai_usage u where u.day >= date_trunc('month', current_date)
$$;

-- 5. Caps and switches, checked when a job is claimed and again when its words are stored ---------------------------

create function private.guide_job_category(kind text) returns text
language sql immutable set search_path = '' as $$
  select case when kind = 'introduction' then 'message' when kind like '%_email' then 'email' else 'post' end
$$;

-- Why a job can't go ahead now: 'wait:<reason>' (try later: off, daily cap, spend limit) or 'skip:<reason>' (never: a
-- member's switch or per-member cap). Null: it may go ahead.
create function private.guide_job_problem(j public.guide_jobs) returns text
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

-- 6. Rules that choose the work (the AI only writes the words) -------------------------------------------------------

-- Facts about a member the guide may use: first name, handle, roles, the city they chose to show, and a short public bio.
-- Never an email address, payments, Lab application, private Space posts or direct messages.
create function private.guide_member_facts(who uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id,
    'firstName', coalesce(nullif(split_part(btrim(p.display_name), ' ', 1), ''), 'there'),
    'handle', p.handle::text,
    'roles', coalesce((select jsonb_agg(coalesce(pr.display_label, r.label) order by pr.rank) from public.profile_roles pr
      join public.roles r on r.id = pr.role_id where pr.profile_id = p.id), '[]'::jsonb),
    'city', case when coalesce((select s.show_location from public.account_settings s where s.profile_id = p.id), false) then nullif(btrim(p.location), '') end,
    'bio', left(regexp_replace(coalesce(p.bio, ''), '\s+', ' ', 'g'), 200))
  from public.profiles p where p.id = who
$$;

-- Up to n members who share a primary role, or the city both chose to show, with a member; the guide may mention them.
create function private.guide_people_like(who uuid, n int) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x.id), '{}') from (
    select o.id from public.profiles o
    where o.id <> who and private.guide_may_tag(o.id)
      and (exists (select 1 from public.profile_roles a join public.profile_roles b on b.role_id = a.role_id and b.rank = 1
                   where a.profile_id = who and a.rank = 1 and b.profile_id = o.id)
        or exists (select 1 from public.profiles me join public.account_settings sm on sm.profile_id = me.id
                   join public.account_settings so on so.profile_id = o.id
                   where me.id = who and sm.show_location and so.show_location and char_length(btrim(me.location)) >= 2
                     and lower(btrim(me.location)) = lower(btrim(o.location))))
    order by o.created_at desc limit greatest(n, 0)) x
$$;

create function private.queue_guide_job(kind text, dedupe text, target uuid, other uuid, space uuid, post uuid, comment uuid, data jsonb, requester uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into public.guide_jobs (kind, dedupe_key, target_profile_id, other_profile_id, space_id, post_id, comment_id, data, requested_by)
    values (kind, dedupe, target, other, space, post, comment, coalesce(data, '{}'::jsonb), requester)
    on conflict (dedupe_key) do nothing;
  return found;
end $$;

-- The first guide Space a newcomer should hear from: the newest non-Lounge guide Space they joined (often the one their
-- invite link was for), else the Lounge.
create function private.guide_home_space(who uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.space_id from public.space_members m join public.guide_spaces g on g.space_id = m.space_id join public.spaces s on s.id = m.space_id
      where m.profile_id = who and s.kind = 'group' and s.trashed_at is null order by m.joined_at desc limit 1),
    (select g.space_id from public.guide_spaces g join public.spaces s on s.id = g.space_id where s.kind = 'lounge'))
$$;

-- Runs from a server job (hourly is plenty). Queues work; sends nothing.
create function public.guide_plan_jobs() returns int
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

-- Triggers that queue work as it happens: a member's first post, a mention of the guide, a reply to its post, a film
-- listed. Lab decisions are never announced (nothing here reads them).
-- Whether some words @mention the guide (the guide reads no Space as a member, so mentions are found in the words).
create function private.mentions_guide(body text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from unnest(private.mentioned_handles(body)) h join public.profiles p on p.id = private.guide_id()
    where lower(coalesce(public.resolve_handle(h), h)) = lower(p.handle::text))
$$;

create function private.guide_watch_posts() returns trigger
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
create trigger guide_watch_posts after insert on public.posts for each row execute function private.guide_watch_posts();

-- A comment that mentions the guide, or answers one of its posts.
create function private.guide_watch_comments() returns trigger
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
create trigger guide_watch_comments after insert on public.comments for each row execute function private.guide_watch_comments();

create function private.guide_watch_films() returns trigger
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
create trigger guide_watch_films after update of status on public.films for each row execute function private.guide_watch_films();

-- 7. The Edge Function's side: claim work, store words ---------------------------------------------------------------

-- Claims up to max_jobs queued jobs that may go ahead now and returns what each needs (service role only). Jobs that
-- a member's switch or cap rules out are skipped and logged; jobs waiting on a daily cap, the spend limit or the off
-- switch stay queued.
create function public.guide_claim_jobs(max_jobs int default 5) returns jsonb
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

-- The checks every piece of the guide's words passes, whoever wrote the prompt: the rich text rules (section 2e), links
-- only to the community's own pages, and @mentions only of the members the rules picked. Emails take no @mentions.
create function private.guide_text_problems(body text, max_plain int, what text, site text, allowed_handles text[]) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  problems text[] := '{}';
  m text[];
  h text;
begin
  if char_length(btrim(coalesce(body, ''))) = 0 then return array['The words were empty.']; end if;
  problems := private.rich_text_problems(body, max_plain, what);
  for m in select regexp_matches(body, '(https?://[^\s)\]]+)', 'gi') loop
    if not (lower(m[1]) = lower(site) or lower(m[1]) like lower(site) || '/%') then
      problems := problems || 'Links may only go to pages on the community site.'::text;
      exit;
    end if;
  end loop;
  for m in select regexp_matches(body, '\]\(([^)\s]+)\)', 'g') loop
    if not (m[1] ~ '^/[A-Za-z0-9/_#?=&.-]*$' or lower(m[1]) = lower(site) or lower(m[1]) like lower(site) || '/%') then
      problems := problems || 'Links may only go to pages on the community site.'::text;
      exit;
    end if;
  end loop;
  foreach h in array private.mentioned_handles(body) loop
    if not (lower(h) = any (select lower(x) from unnest(coalesce(allowed_handles, '{}')) x)) then
      problems := problems || 'The words mention someone the guide may not mention.'::text;
      exit;
    end if;
  end loop;
  return problems;
end $$;

-- A direct message from the guide (never into a conversation the member can't see; it can't be answered yet, as AI
-- accounts can't be messaged, milestone 9).
create function private.guide_send_dm(target uuid, words text) returns uuid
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

-- The Edge Function hands back the words for a claimed job (service role only). Everything is checked again here; the
-- answer says what happened: 'done', 'skipped: <why>', 'waiting: <why>' or 'refused: <why>'.
create function public.guide_store_output(job bigint, body text, input_tokens int default 0, output_tokens int default 0) returns text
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

-- A job that couldn't be finished (Claude refused, errored or isn't connected): back to the queue, or failed after 3 tries.
create function public.guide_release_job(job bigint, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.guide_jobs;
begin
  select * into j from public.guide_jobs x where x.id = job for update;
  if j.id is null or j.status <> 'working' then return; end if;
  if j.attempts >= 3 then
    update public.guide_jobs set status = 'failed', last_error = left(coalesce(reason, ''), 300), done_at = now() where id = job;
    perform private.guide_log_line('guide', 'failed', j.kind, j.id, j.target_profile_id, j.space_id, j.post_id, reason);
  else
    update public.guide_jobs set status = 'queued', claimed_at = null, last_error = left(coalesce(reason, ''), 300) where id = job;
  end if;
end $$;

-- One-click unsubscribe from guide emails. The send-emails job makes a fresh link for each email (only its hash is
-- kept); opening it turns "Let the guide email me" off. Anyone holding the link may do only that.
create function public.issue_guide_unsubscribe(member uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  insert into public.guide_unsubscribes (token_hash, profile_id) values (sha256(convert_to(token, 'UTF8')), member);
  return token;
end $$;

create function public.unsubscribe_guide_emails(token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  select u.profile_id into who from public.guide_unsubscribes u where u.token_hash = sha256(convert_to(coalesce(token, ''), 'UTF8'));
  if who is null then return false; end if;
  update public.account_settings set guide_email = false where profile_id = who;
  update public.email_outbox set status = 'cancelled' where profile_id = who and status = 'queued' and template like 'guide_%';
  return true;
end $$;

-- 8. The Super Admin's side --------------------------------------------------------------------------------------------

create function public.guide_overview() returns jsonb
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

create function public.save_guide_settings(settings jsonb) returns void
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

-- "Ask the guide to write to this member": a short note the guide turns into an email, under the member's switches.
create function public.guide_request_note(member uuid, note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare words text := btrim(coalesce(note, '')); id_out bigint;
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin can ask the guide to write to a member.'; end if;
  if char_length(words) not between 5 and 1000 then raise exception 'Say what the note is about in 5 to 1,000 characters.'; end if;
  if not private.guide_can_consider(member) then raise exception 'That member isn''t here.'; end if;
  if not private.guide_may_email(member) then raise exception 'This member has turned off emails from the guide.'; end if;
  insert into public.guide_jobs (kind, dedupe_key, target_profile_id, data, requested_by)
    values ('note_email', 'note:' || member::text || ':' || gen_random_uuid()::text, member, jsonb_build_object('note', words), auth.uid())
    returning guide_jobs.id into id_out;
  perform private.guide_log_line('guide', 'note_requested', 'note_email', id_out, member, null, null, words);
  return id_out;
end $$;

-- A member's own guide log lines, for "Download my data".
create function public.my_guide_log() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'feature', l.feature, 'action', l.action, 'trigger', l.trigger_kind, 'summary', l.summary) order by l.at), '[]'::jsonb)
  from public.guide_log l where l.target_profile_id = auth.uid() and auth.uid() is not null
$$;

-- 9. Live --------------------------------------------------------------------------------------------------------------

create table public.live_settings (
  id boolean primary key default true check (id),
  -- Who may host Live from the camera: the same people as embedded Live, community moderators and the Super Admin, or the
  -- Super Admin only.
  camera_hosts text not null default 'same_as_embedded' check (camera_hosts in ('same_as_embedded', 'moderators', 'super_admin')),
  -- Cloudflare Stream Live by default; Agora is the alternative (Joey, 2026-11-13). Camera sessions start only once the
  -- Super Admin switches camera Live on, after the chosen provider's server secrets are set.
  camera_provider text not null default 'cloudflare_stream' check (camera_provider in ('cloudflare_stream', 'agora')),
  camera_on boolean not null default false,
  monthly_minute_ceiling int not null default 10000 check (monthly_minute_ceiling between 0 and 10000000),
  warn_at_percent int not null default 80 check (warn_at_percent between 1 and 100),
  -- Null: keep every replay; nothing is deleted on its own.
  replay_retention_days int check (replay_retention_days is null or replay_retention_days between 7 and 3650),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.live_settings default values;

create table public.camera_minutes (
  month date primary key check (month = date_trunc('month', month)::date),
  minutes int not null default 0 check (minutes >= 0)
);

create table public.live_sessions (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  host_id uuid references public.profiles (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  kind text not null check (kind in ('embed', 'join', 'camera')),
  provider text check (provider is null or provider ~ '^[a-z][a-z0-9_-]{1,30}$'),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  status text not null default 'live' check (status in ('live', 'ended')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  minutes int check (minutes is null or minutes >= 0),
  resource_id uuid,
  constraint ended_when_over check ((status = 'live') = (ended_at is null)),
  constraint provider_by_kind check (
    (kind = 'embed' and provider in ('youtube', 'vimeo', 'facebook', 'twitch', 'streamyard'))
    or (kind = 'join' and provider in ('zoom', 'riverside', 'meet'))
    or (kind = 'camera' and provider in ('cloudflare_stream', 'agora')))
);
create index live_sessions_now on public.live_sessions (space_id) where status = 'live';
create index live_sessions_by_host on public.live_sessions (host_id, started_at desc);

-- The link itself: only people who may watch read it. Always the address rebuilt from the stream's id.
create table public.live_session_links (
  session_id uuid primary key references public.live_sessions (id) on delete cascade,
  url text check (url is null or (char_length(url) <= 500 and url ~ '^https://')),
  replay_url text check (replay_url is null or (char_length(replay_url) <= 500 and replay_url ~ '^https://'))
);

-- A camera session's stream at its provider, and its replay. Server-side only (the live-pass function, service role):
-- the broadcast address is a credential, and playback is always through a short-lived signed pass.
create table public.live_camera (
  session_id uuid primary key references public.live_sessions (id) on delete cascade,
  -- The Cloudflare Stream live input (Agora sessions use a channel named after the session and need none).
  input_uid text check (input_uid is null or input_uid ~ '^[a-f0-9]{32}$'),
  -- The replay: a Cloudflare Stream video the host's browser uploaded, playable with signed URLs only.
  replay_uid text unique check (replay_uid is null or replay_uid ~ '^[a-f0-9]{32}$'),
  created_at timestamptz not null default now()
);

-- Chat and questions on the watch page.
create table public.live_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.live_sessions (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('chat', 'question')),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default clock_timestamp(),
  answered_at timestamptz,
  hidden_at timestamptz
);
create index live_messages_in_order on public.live_messages (session_id, created_at);

-- Replays sit in the Resource library, in their Space.
alter table public.resources add column space_id uuid references public.spaces (id) on delete cascade;
create policy "Space resources follow the Space" on public.resources as restrictive for select
  using (space_id is null or private.can_see_space(space_id));
insert into public.resource_categories (id, label, sort_order) values ('live-replays', 'Live replays', 7) on conflict (id) do nothing;
alter table public.live_sessions add constraint live_sessions_resource_id_fkey foreign key (resource_id) references public.resources (id) on delete set null;

create function private.live_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.community_modules m where m.id = 'live'), true)
$$;

-- Who may go live in a Space: the Super Admin, community moderators, and that Space's moderators. Never an AI account,
-- never in a trashed Space.
create function private.can_go_live(space uuid, kind text default 'embed') returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not private.is_ai_account(auth.uid()) and private.is_active_member(auth.uid())
    and private.live_on() and private.space_visibility_of(space) is not null
    and case when kind = 'camera' then
      case (select l.camera_hosts from public.live_settings l)
        when 'super_admin' then private.is_super_admin()
        when 'moderators' then private.can_moderate()
        else private.can_moderate_space(space) end
    else private.can_moderate_space(space) end
$$;

-- Who may watch (and read the link): signed in, Live's tier, and able to see the Space. Never an AI account.
create function private.can_watch_live(session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and private.live_on() and not private.is_ai_account(auth.uid())
    and private.module_access_for(auth.uid(), 'live') = 'full'
    and exists (select 1 from public.live_sessions s where s.id = session and private.can_see_space(s.space_id))
$$;

alter table public.live_settings enable row level security;
alter table public.camera_minutes enable row level security;
alter table public.live_sessions enable row level security;
alter table public.live_session_links enable row level security;
alter table public.live_messages enable row level security;
alter table public.live_camera enable row level security;
create policy "the Super Admin reads Live settings" on public.live_settings for select using (private.is_super_admin());
create policy "the Super Admin reads camera minutes" on public.camera_minutes for select using (private.is_super_admin());
-- Members (never visitors) see that a session is on in Spaces they can see, even below Live's tier (they get an
-- upgrade prompt instead of the player).
create policy "members see Live sessions in Spaces they can see" on public.live_sessions for select
  using (auth.uid() is not null and private.live_on() and private.can_see_space(space_id));
create policy "watchers read the link" on public.live_session_links for select using (private.can_watch_live(session_id));
create policy "watchers read the chat and questions" on public.live_messages for select
  using (private.can_watch_live(session_id) and (hidden_at is null or exists (select 1 from public.live_sessions s where s.id = session_id
    and (s.host_id = auth.uid() or private.can_moderate_space(s.space_id)))));

-- The fixed list of sites, and the link each one is rebuilt to (the app rebuilds the player address the same way, in
-- src/core/richtext/embeds.ts). Facebook, Twitch and StreamYard are for Live only; posts keep the shorter list.
create function private.live_link(raw text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare u text := btrim(coalesce(raw, '')); m text[];
begin
  if u !~* '^https?://' or u ~ '\s' or u ~ '^https?://[^/]*@' then return null; end if;
  m := regexp_match(u, '^https?://(?:www\.|m\.)?(?:youtube\.com/(?:watch\?(?:.*&)?v=|live/|embed/|shorts/)|youtu\.be/)([A-Za-z0-9_-]{11})(?:[?&#/].*)?$', 'i');
  if m is not null then return array['embed', 'youtube', 'https://www.youtube.com/watch?v=' || m[1]]; end if;
  m := regexp_match(u, '^https?://(?:www\.)?vimeo\.com/event/([0-9]{4,12})/?(?:[?#].*)?$', 'i');
  if m is not null then return array['embed', 'vimeo', 'https://vimeo.com/event/' || m[1]]; end if;
  m := regexp_match(u, '^https?://(?:www\.|player\.)?vimeo\.com/(?:video/)?([0-9]{5,12})(?:/([0-9a-f]{6,20}))?/?(?:[?#].*)?$', 'i');
  if m is not null then return array['embed', 'vimeo', 'https://vimeo.com/' || m[1] || coalesce('/' || m[2], '')]; end if;
  m := regexp_match(u, '^https?://(?:www\.|m\.|web\.)?facebook\.com/([A-Za-z0-9.]{1,80})/videos/(?:[^/]+/)?([0-9]{5,25})/?(?:[?#].*)?$', 'i');
  if m is not null then return array['embed', 'facebook', 'https://www.facebook.com/' || m[1] || '/videos/' || m[2] || '/']; end if;
  m := regexp_match(u, '^https?://(?:www\.|m\.|web\.)?facebook\.com/watch/(?:live/)?\?(?:.*&)?v=([0-9]{5,25})(?:[&#].*)?$', 'i');
  if m is not null then return array['embed', 'facebook', 'https://www.facebook.com/watch/?v=' || m[1]]; end if;
  m := regexp_match(u, '^https?://(?:www\.|m\.)?twitch\.tv/videos/([0-9]{5,15})/?(?:[?#].*)?$', 'i');
  if m is not null then return array['embed', 'twitch', 'https://www.twitch.tv/videos/' || m[1]]; end if;
  m := regexp_match(u, '^https?://(?:www\.|m\.)?twitch\.tv/([A-Za-z0-9_]{4,25})/?(?:[?#].*)?$', 'i');
  if m is not null and lower(m[1]) not in ('videos', 'directory', 'settings', 'search', 'login', 'signup') then
    return array['embed', 'twitch', 'https://www.twitch.tv/' || lower(m[1])];
  end if;
  m := regexp_match(u, '^https?://(?:www\.)?streamyard\.com/(?:watch/)?([A-Za-z0-9]{8,20})/?(?:[?#].*)?$', 'i');
  if m is not null then return array['embed', 'streamyard', 'https://streamyard.com/watch/' || m[1]]; end if;
  m := regexp_match(u, '^https?://([a-z0-9-]{1,40}\.)?zoom\.us/(?:j|w|my)/([0-9]{9,11})(?:\?(?:.*&)?pwd=([A-Za-z0-9._-]{1,80}))?(?:[&#].*)?$', 'i');
  if m is not null then return array['join', 'zoom', 'https://' || coalesce(lower(m[1]), '') || 'zoom.us/j/' || m[2] || coalesce('?pwd=' || m[3], '')]; end if;
  m := regexp_match(u, '^https?://meet\.google\.com/([a-z]{3}-[a-z]{4}-[a-z]{3})/?(?:[?#].*)?$', 'i');
  if m is not null then return array['join', 'meet', 'https://meet.google.com/' || lower(m[1])]; end if;
  m := regexp_match(u, '^https?://(?:www\.)?riverside\.(fm|com)/studio/([A-Za-z0-9-]{3,80})/?(?:\?(?:.*&)?t=([A-Za-z0-9]{6,60}))?(?:[&#].*)?$', 'i');
  if m is not null then return array['join', 'riverside', 'https://riverside.' || lower(m[1]) || '/studio/' || m[2] || coalesce('?t=' || m[3], '')]; end if;
  return null;
end $$;

create function private.camera_minutes_this_month() returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.minutes from public.camera_minutes c where c.month = date_trunc('month', current_date)::date), 0)
$$;

-- Go live. Embedded: a link from the fixed list. Camera: no link; the provider (once chosen) hands out passes.
create function public.start_live_session(space uuid, kind text, link text, title text, description text default '', event uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  parsed text[];
  l public.live_settings;
  id_out uuid;
  t text := btrim(coalesce(title, ''));
begin
  if me is null then raise exception 'Sign in to go live.'; end if;
  if kind not in ('link', 'camera') then raise exception 'Choose a link or the camera.'; end if;
  if not private.can_go_live(space, case when kind = 'camera' then 'camera' else 'embed' end) then
    raise exception 'Only the Super Admin, community moderators and this Space''s moderators can go live here.';
  end if;
  if char_length(t) not between 3 and 120 then raise exception 'Give the session a title of 3 to 120 characters.'; end if;
  if exists (select 1 from public.live_sessions s where s.host_id = me and s.status = 'live') then
    raise exception 'You''re already live. End that session first.';
  end if;
  if event is not null and not exists (select 1 from public.events e where e.id = event and (e.space_id = space or e.space_id is null)) then
    raise exception 'That event isn''t in this Space.';
  end if;
  if kind = 'camera' then
    select * into l from public.live_settings;
    if not l.camera_on then raise exception 'Live from the camera isn''t connected yet.'; end if;
    if private.camera_minutes_this_month() >= l.monthly_minute_ceiling then
      raise exception 'This month''s camera Live minutes are used up. Embedded Live still works.';
    end if;
    insert into public.live_sessions (space_id, host_id, event_id, kind, provider, title, description)
      values (space, me, event, 'camera', l.camera_provider, t, left(btrim(coalesce(description, '')), 1000)) returning live_sessions.id into id_out;
    insert into public.live_session_links (session_id, url) values (id_out, null);
  else
    parsed := private.live_link(link);
    if parsed is null then
      raise exception 'Paste a YouTube, Facebook, Twitch, Vimeo or StreamYard link, or a Zoom, Riverside or Google Meet link.';
    end if;
    insert into public.live_sessions (space_id, host_id, event_id, kind, provider, title, description)
      values (space, me, event, parsed[1], parsed[2], t, left(btrim(coalesce(description, '')), 1000)) returning live_sessions.id into id_out;
    insert into public.live_session_links (session_id, url) values (id_out, parsed[3]);
  end if;
  -- "Live now" to the Space's members, under their notification settings.
  insert into public.notifications (profile_id, kind, actor_id, space_id, link)
    select m.profile_id, 'live_now', me, space, '/live/' || id_out::text from public.space_members m
    join public.profiles p on p.id = m.profile_id
    where m.space_id = space and m.profile_id <> me and p.deleted_at is null and p.trashed_at is null and not p.is_ai
      and private.wants_notice(m.profile_id, 'live_now');
  perform private.write_audit_about('live', 'Went live: ' || t, 'space', space::text, null, jsonb_build_object('session', id_out, 'kind', kind));
  return id_out;
end $$;

-- End a session (the host, the Space's moderators, community moderators, the Super Admin). The replay link (the
-- platform keeps the recording) goes into that Space's Resource library.
create function public.end_live_session(session uuid, replay_link text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.live_sessions;
  replay text;
  parsed text[];
  res uuid;
  mins int;
begin
  select * into s from public.live_sessions x where x.id = session for update;
  if s.id is null then raise exception 'That session isn''t here.'; end if;
  if s.host_id is distinct from auth.uid() and not private.can_moderate_space(s.space_id) then
    raise exception 'Only the host or a moderator can end this session.';
  end if;
  if s.status = 'ended' then return s.resource_id; end if;
  if nullif(btrim(coalesce(replay_link, '')), '') is not null then
    parsed := private.live_link(replay_link);
    if parsed is null or parsed[1] <> 'embed' then raise exception 'A replay link must be a YouTube, Facebook, Twitch, Vimeo or StreamYard link.'; end if;
    replay := parsed[3];
  elsif s.kind = 'embed' and s.provider in ('youtube', 'vimeo', 'facebook', 'twitch') then
    -- These platforms keep the recording at the same address (a Twitch channel keeps it under its videos).
    replay := (select l.url from public.live_session_links l where l.session_id = s.id);
  elsif s.kind = 'camera' and exists (select 1 from public.live_camera c where c.session_id = s.id and c.replay_uid is not null) then
    -- The host's recording went to Cloudflare Stream; it plays on the session's own page, for people who can watch it.
    replay := (select g.site_url from public.guide_settings g) || '/live/' || s.id::text;
  end if;
  mins := greatest(1, ceil(extract(epoch from now() - s.started_at) / 60.0)::int);
  update public.live_sessions set status = 'ended', ended_at = now(), minutes = mins where id = s.id;
  if s.kind = 'camera' then
    insert into public.camera_minutes (month, minutes) values (date_trunc('month', current_date)::date, mins)
      on conflict (month) do update set minutes = public.camera_minutes.minutes + excluded.minutes;
  end if;
  if replay is not null then
    update public.live_session_links set replay_url = replay where session_id = s.id;
    insert into public.resources (title, description, category_id, created_by, space_id)
      values (left('Replay: ' || s.title, 120), left(s.description, 1000), 'live-replays', coalesce(s.host_id, auth.uid()), s.space_id) returning id into res;
    insert into public.resource_versions (resource_id, version, link_url, note, created_by) values (res, 1, replay, 'Live replay', coalesce(s.host_id, auth.uid()));
    update public.live_sessions set resource_id = res where id = s.id;
  end if;
  perform private.write_audit_about('live', 'Ended a Live session: ' || s.title, 'space', s.space_id::text, null, jsonb_build_object('session', s.id, 'replay', replay is not null));
  return res;
end $$;

-- Minutes the camera provider reports later (service role), on top of the host's own minutes counted at the end.
create function public.add_camera_minutes(minutes int) returns int
language sql security definer set search_path = '' as $$
  insert into public.camera_minutes (month, minutes) values (date_trunc('month', current_date)::date, greatest(coalesce(minutes, 0), 0))
    on conflict (month) do update set minutes = public.camera_minutes.minutes + excluded.minutes
  returning minutes
$$;

create function public.post_live_message(session uuid, kind text, body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); words text := btrim(coalesce(body, '')); id_out uuid;
begin
  if me is null then raise exception 'Sign in to chat.'; end if;
  if private.is_ai_account(me) then raise exception 'AI accounts don''t chat in Live sessions.'; end if;
  if kind not in ('chat', 'question') then raise exception 'Choose chat or a question.'; end if;
  if not private.can_watch_live(session) then raise exception 'You can''t take part in this session.'; end if;
  if not exists (select 1 from public.live_sessions s where s.id = session and s.status = 'live') then raise exception 'This session has ended.'; end if;
  if char_length(words) = 0 then raise exception 'Write something first.'; end if;
  if char_length(words) > 500 then raise exception 'Keep it to 500 characters.'; end if;
  if (select count(*) from public.live_messages m where m.author_id = me and m.created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Slow down a little: 10 messages a minute at most.';
  end if;
  insert into public.live_messages (session_id, author_id, kind, body) values (session, me, kind, words) returning id into id_out;
  return id_out;
end $$;

-- The host and moderators mark questions answered and hide messages.
create function public.moderate_live_message(message uuid, action text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.live_messages; s public.live_sessions;
begin
  select * into m from public.live_messages x where x.id = message;
  select * into s from public.live_sessions x where x.id = m.session_id;
  if m.id is null then raise exception 'That message isn''t here.'; end if;
  if s.host_id is distinct from auth.uid() and not private.can_moderate_space(s.space_id) then raise exception 'Only the host or a moderator can do that.'; end if;
  if action = 'answered' then update public.live_messages set answered_at = now() where id = message;
  elsif action = 'unanswered' then update public.live_messages set answered_at = null where id = message;
  elsif action = 'hide' then update public.live_messages set hidden_at = now() where id = message;
  elsif action = 'show' then update public.live_messages set hidden_at = null where id = message;
  else raise exception 'Choose answered, unanswered, hide or show.'; end if;
end $$;

-- What the screens need about Live: may I go live here, may I watch, and the camera budget.
create function public.live_access(space uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'watch', auth.uid() is not null and private.live_on() and private.module_access_for(auth.uid(), 'live') = 'full',
    'goLive', space is not null and private.can_go_live(space, 'embed'),
    'goLiveCamera', space is not null and private.can_go_live(space, 'camera'),
    'cameraConnected', (select l.camera_on from public.live_settings l),
    'cameraProvider', (select l.camera_provider from public.live_settings l),
    'cameraMinutesLeft', greatest((select l.monthly_minute_ceiling from public.live_settings l) - private.camera_minutes_this_month(), 0))
$$;

-- For a camera pass (the live-pass function): host or viewer for this session, or null.
create function public.live_pass_role(session uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.live_sessions s where s.id = session and s.kind = 'camera' and s.status = 'live') then null
    when exists (select 1 from public.live_sessions s where s.id = session and s.host_id = auth.uid()) then 'host'
    when private.can_watch_live(session) then 'viewer'
    else null end
$$;

-- A camera session's replay: the Stream video id, for people who can watch the session.
create function public.live_replay(session uuid) returns text
language sql stable security definer set search_path = '' as $$
  select c.replay_uid from public.live_camera c where c.session_id = session and private.can_watch_live(session)
$$;

-- Live replays play (through the stream-video function's signed pass) for people who can watch the session, on top of
-- the videos already allowed. Same as milestone 3's rule otherwise.
create or replace function private.can_play_video(video text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin()
    or exists (select 1 from public.posts p where p.media->>'streamUid' = video and private.can_see_post(p.id))
    or exists (select 1 from public.hero_slides s where s.upload_path = 'stream:' || video and private.can_see_hero(s.slider_id))
    or exists (select 1 from public.live_camera c where c.replay_uid = video and private.can_watch_live(c.session_id))
$$;

create function public.live_usage() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.live_settings; used int := private.camera_minutes_this_month();
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sees Live settings.'; end if;
  select * into l from public.live_settings;
  return jsonb_build_object('settings', to_jsonb(l) - 'id' - 'updated_by', 'minutesThisMonth', used,
    'nearLimit', used >= l.monthly_minute_ceiling * l.warn_at_percent / 100.0, 'atLimit', used >= l.monthly_minute_ceiling);
end $$;

create function public.save_live_settings(settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare before_row jsonb;
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin changes Live settings.'; end if;
  select to_jsonb(l) - 'updated_at' - 'updated_by' - 'id' into before_row from public.live_settings l;
  update public.live_settings set
    camera_hosts = coalesce(settings->>'cameraHosts', camera_hosts),
    camera_provider = coalesce(settings->>'cameraProvider', camera_provider),
    camera_on = coalesce((settings->>'cameraOn')::boolean, camera_on),
    monthly_minute_ceiling = coalesce((settings->>'monthlyMinuteCeiling')::int, monthly_minute_ceiling),
    warn_at_percent = coalesce((settings->>'warnAtPercent')::int, warn_at_percent),
    replay_retention_days = case when settings ? 'replayRetentionDays' then (settings->>'replayRetentionDays')::int else replay_retention_days end,
    updated_at = now(), updated_by = auth.uid();
  perform private.write_audit_about('live', 'Changed Live settings', null, null, before_row,
    (select to_jsonb(l) - 'updated_at' - 'updated_by' - 'id' from public.live_settings l));
end $$;

-- 10. Deleting an account removes the guide's log and jobs about that person and their Live chat ---------------------

create function private.forget_ai_live() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    delete from public.guide_log where target_profile_id = new.id;
    delete from public.guide_jobs where target_profile_id = new.id or other_profile_id = new.id;
    delete from public.guide_unsubscribes where profile_id = new.id;
    delete from public.live_messages where author_id = new.id;
    update public.live_sessions set status = 'ended', ended_at = now() where host_id = new.id and status = 'live';
  end if;
  return new;
end $$;
create trigger forget_ai_live after update of deleted_at on public.profiles for each row execute function private.forget_ai_live();

-- 11. Grants: read through the rules above; every write goes through the functions ------------------------------------

revoke all on public.guide_settings, public.guide_spaces, public.guide_log, public.guide_jobs, public.guide_unsubscribes,
  public.live_settings, public.camera_minutes, public.live_sessions, public.live_session_links, public.live_messages, public.live_camera
  from anon, authenticated, service_role;
grant select on public.guide_settings, public.guide_spaces, public.guide_log, public.guide_jobs,
  public.live_settings, public.camera_minutes, public.live_sessions, public.live_session_links, public.live_messages
  to authenticated;
grant all on public.guide_settings, public.guide_spaces, public.guide_log, public.guide_jobs, public.guide_unsubscribes,
  public.live_settings, public.camera_minutes, public.live_sessions, public.live_session_links, public.live_messages, public.live_camera
  to service_role;

-- Used inside reading rules, so every role may call them.
grant execute on function private.is_guide_space(uuid), private.guide_id(), private.live_on(), private.can_go_live(uuid, text),
  private.can_watch_live(uuid) to anon, authenticated, service_role;
revoke execute on function private.guide_log_line(text, text, text, bigint, uuid, uuid, uuid, text), private.log_support_reply(),
  private.price_ai_usage(), private.queue_guide_job(text, text, uuid, uuid, uuid, uuid, uuid, jsonb, uuid), private.guide_send_dm(uuid, text),
  private.guide_watch_posts(), private.guide_watch_comments(), private.guide_watch_films(),
  private.forget_ai_live(), private.refuse_ai_space_role(), private.guide_member_facts(uuid), private.guide_job_problem(public.guide_jobs)
  from public, anon, authenticated;

revoke execute on function public.guide_plan_jobs(), public.guide_claim_jobs(int), public.guide_store_output(bigint, text, int, int),
  public.guide_release_job(bigint, text), public.issue_guide_unsubscribe(uuid), public.unsubscribe_guide_emails(text), public.guide_overview(),
  public.save_guide_settings(jsonb), public.guide_request_note(uuid, text), public.my_guide_log(),
  public.start_live_session(uuid, text, text, text, text, uuid), public.end_live_session(uuid, text), public.add_camera_minutes(int),
  public.post_live_message(uuid, text, text), public.moderate_live_message(uuid, text), public.live_access(uuid), public.live_pass_role(uuid),
  public.live_replay(uuid), public.live_usage(), public.save_live_settings(jsonb)
  from public, anon, authenticated;
grant execute on function public.guide_plan_jobs(), public.guide_claim_jobs(int), public.guide_store_output(bigint, text, int, int),
  public.guide_release_job(bigint, text), public.issue_guide_unsubscribe(uuid), public.add_camera_minutes(int) to service_role;
-- The unsubscribe link works without signing in.
grant execute on function public.unsubscribe_guide_emails(text) to anon, authenticated;
grant execute on function public.guide_overview(), public.save_guide_settings(jsonb), public.guide_request_note(uuid, text), public.my_guide_log(),
  public.start_live_session(uuid, text, text, text, text, uuid), public.end_live_session(uuid, text), public.post_live_message(uuid, text, text),
  public.moderate_live_message(uuid, text), public.live_access(uuid), public.live_pass_role(uuid), public.live_replay(uuid), public.live_usage(),
  public.save_live_settings(jsonb)
  to authenticated;
