-- Phase 2, milestone 8: community features I (plan item 8, sections 2l and 5a).
--
--   1. Notifications follow each member's settings (mentions, comments, events, Space activity). Reactions stay
--      always on (Joey, milestone 3). New kinds: event updates, a waitlist spot opening, answers, and Actors & Crew
--      contact requests. "Show when I'm online" joins Settings, Privacy (on by default).
--   2. Saved posts: private to each member, and only for posts they can see.
--   3. Tags: #words in a post become tags, kept in post_tags by a trigger.
--   4. Search: one function over posts, members, Spaces, events, projects and resources. It runs with the
--      caller's own rights (security invoker), so it finds only what that person may already see.
--   5. Events: RSVPs (going, interested), an optional capacity with a waitlist that moves up by itself, and
--      workshop registration (required sign-up, closing time). Changing an event's date or status tells everyone
--      who said they're going. Calendar links are made in the app.
--   6. Actors & Crew (was "Talent Pool"; Joey, 2026-11-13): one listing per member, shown on the Actors tab, the
--      Crew tab or both from their roles. Listing needs the Talent tier or above (Admin, Modules), searching needs
--      Filmmaker or above, contact goes through the platform only and never shows an email or phone number. AI
--      accounts are never listed. Turning the listing off hides it at once.
--   7. Polls and questions: a post can be a poll (one vote per member, changeable until it closes) or a question
--      (answers are comments, voted up, and the asker can mark the best one).
--   8. Resource library: shared files and links with categories and versions, in a private storage bucket.
--      Community moderators and the Super Admin add them; everyone signed in can read them unless a minimum tier
--      is set.
--   9. Discussions: a Discussions tab in a Space, built on posts. A thread is a post with a title, in one of the
--      Space's categories; its moderators manage the categories.
--  10. Discovery: the Super Admin's section settings, and members near you (the city a member chose to show,
--      never device location).
--  11. Weekly digest: the weekly choice of the existing "Email summary" setting. A server job queues one email per
--      member with the week's top posts and upcoming events they can see. Nothing is sent until Resend is connected.
--
-- Hard rules kept: none of this grants Lab access, a tier or a role; trashed things stay hidden everywhere.

-- 0. New module switches, notification kinds, audit area ------------------------------------------------------

insert into public.community_modules (id, enabled) values ('discovery', true), ('polls', true), ('resources', true)
  on conflict (id) do nothing;
insert into public.module_access (module_id, rule) values
  ('resources', '{"kind":"min","tier":"storyteller","below":"view"}'::jsonb)
  on conflict (module_id) do nothing;

alter table public.space_modules drop constraint space_modules_module_id_check;
alter table public.space_modules add constraint space_modules_module_id_check check (module_id in ('activity', 'events', 'members_list', 'discussions'));

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted',
  'event_update', 'waitlist_spot', 'answer', 'best_answer', 'listing_contact', 'space_post'));
alter table public.notifications add column event_id uuid references public.events (id) on delete cascade;

alter table public.account_settings add column show_online boolean not null default true;

alter table public.email_outbox drop constraint email_outbox_template_check;
alter table public.email_outbox add constraint email_outbox_template_check check (template in (
  'lab_received', 'lab_approved', 'lab_declined', 'lab_info_requested', 'trial_ending', 'payment_failed',
  'member_invite', 'bug_report', 'support_person', 'health_alert', 'weekly_digest'));

-- 1. Notifications follow the member's settings ----------------------------------------------------------------

create or replace function private.wants_notice(recipient uuid, what text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case what
      when 'mention' then s.notify_mentions
      when 'reply' then s.notify_comments
      when 'answer' then s.notify_comments
      when 'best_answer' then s.notify_comments
      when 'event_update' then s.notify_events
      when 'waitlist_spot' then s.notify_events
      when 'space_post' then s.notify_space_activity
      else true
    end
    from public.account_settings s where s.profile_id = recipient), true)
$$;

create or replace function private.notify(recipient uuid, what text, actor uuid, post uuid default null, comment uuid default null,
  space uuid default null, reaction public.reaction_kind default null, detail text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (profile_id, kind, actor_id, post_id, comment_id, space_id, reaction, detail)
  select recipient, what, actor, post, comment, space, reaction, detail
  where recipient is not null and recipient is distinct from actor
    and exists (select 1 from public.profiles p where p.id = recipient and p.deleted_at is null)
    and private.wants_notice(recipient, what)
$$;

create function private.notify_event(recipient uuid, what text, actor uuid, event uuid, detail text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (profile_id, kind, actor_id, event_id, detail)
  select recipient, what, actor, event, detail
  where recipient is not null and recipient is distinct from actor
    and exists (select 1 from public.profiles p where p.id = recipient and p.deleted_at is null)
    and private.wants_notice(recipient, what)
$$;

-- 2. Saved posts --------------------------------------------------------------------------------------------

create table public.saved_posts (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, post_id)
);
create index saved_posts_newest on public.saved_posts (profile_id, created_at desc);
alter table public.saved_posts enable row level security;
create policy "see your own saved posts" on public.saved_posts for select using (profile_id = auth.uid());
create policy "save posts you can see" on public.saved_posts for insert
  with check (profile_id = auth.uid() and private.can_see_post(post_id));
create policy "unsave your own" on public.saved_posts for delete using (profile_id = auth.uid());

-- 3. Tags ---------------------------------------------------------------------------------------------------

create table public.post_tags (
  post_id uuid not null references public.posts (id) on delete cascade,
  tag extensions.citext not null check (char_length(tag::text) between 2 and 40 and tag::text ~ '^[a-z0-9][a-z0-9_]*$'),
  primary key (post_id, tag)
);
create index post_tags_by_tag on public.post_tags (tag);
alter table public.post_tags enable row level security;
create policy "tags follow their post" on public.post_tags for select using (private.can_see_post(post_id));

create function private.tags_in(body text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct lower(m[1])) filter (where char_length(m[1]) between 2 and 40), '{}')
  from (select regexp_matches(coalesce(body, ''), '(?:^|[^A-Za-z0-9_&/#])#([A-Za-z0-9][A-Za-z0-9_]*)', 'g') m) x
$$;

create function private.sync_post_tags() returns trigger
language plpgsql security definer set search_path = '' as $$
declare wanted text[] := (select array(select t from unnest(private.tags_in(new.body)) t limit 10));
begin
  if tg_op = 'UPDATE' and new.body is not distinct from old.body then return null; end if;
  delete from public.post_tags pt where pt.post_id = new.id and not (pt.tag::text = any (wanted));
  insert into public.post_tags (post_id, tag) select new.id, t from unnest(wanted) t on conflict do nothing;
  return null;
end $$;
create trigger sync_post_tags after insert or update of body on public.posts for each row execute function private.sync_post_tags();
insert into public.post_tags (post_id, tag)
  select p.id, t from public.posts p cross join lateral unnest(private.tags_in(p.body)) t on conflict do nothing;

create function public.popular_tags(max_results int default 12) returns table (tag text, uses bigint)
language sql stable set search_path = '' as $$
  select pt.tag::text, count(*) from public.post_tags pt join public.posts p on p.id = pt.post_id
  where p.created_at > now() - interval '30 days' group by pt.tag order by 2 desc, 1 limit least(greatest(max_results, 1), 30)
$$;

-- 5 (before search, which reads it). Events: RSVPs, capacity, waitlist and registration ------------------------

alter table public.events
  add column capacity int check (capacity is null or capacity between 1 and 10000),
  add column registration_required boolean not null default false,
  add column registration_closes_at timestamptz;

create table public.event_rsvps (
  event_id uuid not null references public.events (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('going', 'interested', 'waitlist')),
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (event_id, profile_id)
);
create index event_rsvps_line on public.event_rsvps (event_id, status, created_at);
alter table public.event_rsvps enable row level security;

create function private.can_manage_event(event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_moderate() or exists (
    select 1 from public.events e where e.id = event
      and (e.created_by = auth.uid() or (e.space_id is not null and private.can_moderate_space(e.space_id))))
$$;

-- Going lists are seen by signed-in members who can see the event; the waitlist and sign-up notes by its organisers.
create policy "see who's going to events you can see" on public.event_rsvps for select using (
  auth.uid() is not null and exists (select 1 from public.events e where e.id = event_id)
  and (status in ('going', 'interested') or profile_id = auth.uid() or private.can_manage_event(event_id)));
create policy "RSVP for yourself to events you can see" on public.event_rsvps for insert with check (
  profile_id = auth.uid() and exists (select 1 from public.events e where e.id = event_id));
create policy "change your own RSVP" on public.event_rsvps for update using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy "cancel your own RSVP" on public.event_rsvps for delete using (profile_id = auth.uid() or private.can_manage_event(event_id));

-- Capacity and registration are checked on every change; a full event puts new "going" on the waitlist.
create function private.check_rsvp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.events; taken int;
begin
  select * into e from public.events x where x.id = new.event_id;
  if e.trashed_at is not null or e.status = 'cancelled' then raise exception 'This event isn''t taking RSVPs.'; end if;
  if e.starts_at < now() - interval '12 hours' then raise exception 'This event has already happened.'; end if;
  if e.registration_required and new.status = 'interested' then raise exception 'This workshop needs a sign-up, not an "interested".'; end if;
  -- Asking for the waitlist means asking to go; a full event puts you on it below.
  if new.status = 'waitlist' and (tg_op = 'INSERT' or old.status <> 'waitlist') then new.status := 'going'; end if;
  -- Closing stops new sign-ups, not the waitlist moving up (which runs inside another trigger).
  if pg_trigger_depth() = 1 and e.registration_closes_at is not null and e.registration_closes_at < now()
    and (tg_op = 'INSERT' or old.status not in ('going', 'waitlist')) and new.status = 'going' then
    raise exception 'Sign-ups for this workshop have closed.';
  end if;
  if new.status = 'going' and e.capacity is not null and (tg_op = 'INSERT' or old.status <> 'going') then
    select count(*) into taken from public.event_rsvps r where r.event_id = new.event_id and r.status = 'going';
    if taken >= e.capacity then new.status := 'waitlist'; end if;
  end if;
  -- Place in line is the moment of asking (clock time, so two asks in one transaction still keep their order).
  new.created_at := case when tg_op = 'UPDATE' and old.status = new.status then old.created_at else clock_timestamp() end;
  new.updated_at := now();
  return new;
end $$;
create trigger check_rsvp before insert or update on public.event_rsvps for each row execute function private.check_rsvp();

-- When a "going" place frees up, the first person on the waitlist moves up and is told.
create function private.promote_waitlist(event uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.events; taken int; nxt uuid;
begin
  select * into e from public.events x where x.id = event;
  if e.capacity is null then return; end if;
  loop
    select count(*) into taken from public.event_rsvps r where r.event_id = event and r.status = 'going';
    exit when taken >= e.capacity;
    select r.profile_id into nxt from public.event_rsvps r where r.event_id = event and r.status = 'waitlist' order by r.created_at, r.profile_id limit 1;
    exit when nxt is null;
    update public.event_rsvps r set status = 'going' where r.event_id = event and r.profile_id = nxt;
    perform private.notify_event(nxt, 'waitlist_spot', null, event);
  end loop;
end $$;

create function private.after_rsvp_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'going' then perform private.promote_waitlist(old.event_id); end if;
    return null;
  end if;
  if old.status = 'going' and new.status <> 'going' then perform private.promote_waitlist(new.event_id); end if;
  return null;
end $$;
create trigger after_rsvp_change after update or delete on public.event_rsvps for each row execute function private.after_rsvp_change();

-- A bigger capacity moves people up; a changed date or status tells everyone going or waiting.
create function private.after_event_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; what text;
begin
  if new.capacity is distinct from old.capacity then perform private.promote_waitlist(new.id); end if;
  if new.status is distinct from old.status then what := 'status:' || new.status::text;
  elsif new.starts_at is distinct from old.starts_at then what := 'moved';
  elsif new.location is distinct from old.location then what := 'place';
  end if;
  if what is not null and new.trashed_at is null then
    for r in select x.profile_id from public.event_rsvps x where x.event_id = new.id and x.status in ('going', 'waitlist') loop
      perform private.notify_event(r.profile_id, 'event_update', auth.uid(), new.id, left(what, 40));
    end loop;
  end if;
  return null;
end $$;
create trigger after_event_change after update of capacity, status, starts_at, location on public.events
  for each row execute function private.after_event_change();

create function private.rsvp_counts(event uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'going', count(*) filter (where r.status = 'going'),
    'interested', count(*) filter (where r.status = 'interested'),
    'waitlist', count(*) filter (where r.status = 'waitlist'))
  from public.event_rsvps r where r.event_id = event
$$;

-- Counts for an event the caller can see (the events policy decides), with their own answer.
create function public.event_attendance(event uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare e public.events;
begin
  select * into e from public.events x where x.id = event;
  if not found then return null; end if;
  return private.rsvp_counts(event) || jsonb_build_object(
    'capacity', e.capacity, 'registrationRequired', e.registration_required, 'registrationClosesAt', e.registration_closes_at,
    'mine', (select r.status from public.event_rsvps r where r.event_id = event and r.profile_id = auth.uid()));
end $$;

-- 6. Actors & Crew -------------------------------------------------------------------------------------------

create table public.talent_listings (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  listed boolean not null default true,
  headline text not null default '' check (char_length(headline) <= 120),
  availability text not null default 'open' check (availability in ('open', 'from', 'booked')),
  available_from date,
  travel text not null default 'local' check (travel in ('local', 'regional', 'anywhere', 'remote')),
  skills text[] not null default '{}' check (cardinality(skills) <= 20),
  reel_url text check (reel_url is null or (char_length(reel_url) <= 300 and reel_url ~ '^https://')),
  -- Actors
  playing_age_min int check (playing_age_min is null or playing_age_min between 1 and 99),
  playing_age_max int check (playing_age_max is null or playing_age_max between 1 and 99),
  union_status text check (union_status is null or union_status in ('non_union', 'sag_eligible', 'sag_aftra', 'equity', 'other')),
  -- Crew
  experience text check (experience is null or experience in ('new', 'some', 'experienced', 'head_of_department')),
  gear text[] not null default '{}' check (cardinality(gear) <= 20),
  day_rate text not null default '' check (char_length(day_rate) <= 60),
  updated_at timestamptz not null default now(),
  constraint playing_age_order check (playing_age_min is null or playing_age_max is null or playing_age_min <= playing_age_max),
  constraint from_needs_a_date check (availability <> 'from' or available_from is not null)
);
alter table public.talent_listings enable row level security;

create function private.can_be_listed(who uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select who is not null and not private.is_ai_account(who) and not private.is_trashed_profile(who)
    and exists (select 1 from public.profiles p where p.id = who and p.deleted_at is null)
    and private.module_access_for(who, 'talent') = 'full'
$$;

create function private.can_search_talent() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (private.is_super_admin() or private.can_moderate()
    or (private.module_access_for(auth.uid(), 'talent') <> 'locked' and private.tier_rank(private.effective_tier(auth.uid())) >= private.tier_rank('filmmaker')))
$$;

-- What Actors & Crew lets the person asking do, for the screens (the policies and functions still decide).
create function public.my_talent_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('canList', private.can_be_listed(auth.uid()), 'canSearch', private.can_search_talent())
$$;

create policy "see your own listing" on public.talent_listings for select using (profile_id = auth.uid() or private.is_super_admin());
create policy "make your own listing" on public.talent_listings for insert with check (profile_id = auth.uid() and private.can_be_listed(auth.uid()));
create policy "change your own listing" on public.talent_listings for update using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy "remove your own listing" on public.talent_listings for delete using (profile_id = auth.uid() or private.is_super_admin());

create function private.touch_listing() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.profile_id <> old.profile_id then raise exception 'That can''t be changed.'; end if;
  new.skills := array(select distinct left(trim(s), 40) from unnest(new.skills) s where trim(s) <> '');
  new.gear := array(select distinct left(trim(s), 60) from unnest(new.gear) s where trim(s) <> '');
  new.updated_at := now();
  return new;
end $$;
create trigger touch_listing before insert or update on public.talent_listings for each row execute function private.touch_listing();

-- The search behind the Actors and Crew tabs. Filmmaker tier and up (and the team); everyone else is refused.
create function public.find_talent(side text, role text default null, skill text default null, place text default null,
  available_only boolean default false, max_results int default 60)
returns table (profile_id uuid, handle text, display_name text, avatar jsonb, location text, roles jsonb, headline text,
  availability text, available_from date, travel text, skills text[], reel_url text, playing_age_min int, playing_age_max int,
  union_status text, experience text, gear text[], day_rate text, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if side not in ('actors', 'crew') then raise exception 'Choose Actors or Crew.'; end if;
  if not private.can_search_talent() then raise exception 'Searching Actors & Crew needs the Filmmaker tier or above.'; end if;
  return query
  select p.id, p.handle::text, p.display_name, p.avatar, case when s.show_location then p.location else '' end,
    (select coalesce(jsonb_agg(jsonb_build_object('roleId', pr.role_id, 'rank', pr.rank, 'displayLabel', pr.display_label) order by pr.rank), '[]')
       from public.profile_roles pr where pr.profile_id = p.id),
    l.headline, l.availability, l.available_from, l.travel, l.skills, l.reel_url,
    case when side = 'actors' then l.playing_age_min end, case when side = 'actors' then l.playing_age_max end,
    case when side = 'actors' then l.union_status end, case when side = 'crew' then l.experience end,
    case when side = 'crew' then l.gear else '{}'::text[] end, case when side = 'crew' then l.day_rate else '' end, l.updated_at
  from public.talent_listings l
  join public.profiles p on p.id = l.profile_id
  left join public.account_settings s on s.profile_id = p.id
  where l.listed and private.can_be_listed(p.id)
    and exists (select 1 from public.profile_roles pr join public.roles r on r.id = pr.role_id
                where pr.profile_id = p.id and ((side = 'actors') = (r.category_id = 'actor'))
                  and (find_talent.role is null or r.id = find_talent.role))
    and (skill is null or exists (select 1 from unnest(l.skills || l.gear) k where k ilike '%' || skill || '%'))
    and (place is null or (coalesce(s.show_location, true) and p.location ilike '%' || place || '%') or l.travel in ('anywhere', 'remote'))
    and (not available_only or l.availability = 'open' or (l.availability = 'from' and l.available_from <= current_date + 30))
  order by (l.availability = 'open') desc, l.updated_at desc
  limit least(greatest(max_results, 1), 200);
end $$;

-- Contact through the platform only: a short message the member sees on their listing and in notifications.
create table public.talent_contacts (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  project text not null default '' check (char_length(project) <= 120),
  message text not null check (char_length(message) between 10 and 1500),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index talent_contacts_inbox on public.talent_contacts (to_id, created_at desc);
alter table public.talent_contacts enable row level security;
create policy "see contacts you sent or got" on public.talent_contacts for select using (from_id = auth.uid() or to_id = auth.uid());
create policy "mark your contacts read" on public.talent_contacts for update using (to_id = auth.uid()) with check (to_id = auth.uid());

create function public.contact_listing(member uuid, project text, message text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); id uuid;
begin
  if not private.can_search_talent() then raise exception 'Contacting Actors & Crew needs the Filmmaker tier or above.'; end if;
  if member = me then raise exception 'That''s your own listing.'; end if;
  if not exists (select 1 from public.talent_listings l where l.profile_id = member and l.listed) or not private.can_be_listed(member) then
    raise exception 'This listing isn''t available.';
  end if;
  if char_length(trim(coalesce(message, ''))) < 10 then raise exception 'Write a few words about the project (10 characters or more).'; end if;
  if (select count(*) from public.talent_contacts c where c.from_id = me and c.created_at > now() - interval '1 day') >= 20 then
    raise exception 'You''ve sent 20 contact requests today. Try again tomorrow.';
  end if;
  if exists (select 1 from public.talent_contacts c where c.from_id = me and c.to_id = member and c.created_at > now() - interval '1 day') then
    raise exception 'You already contacted this member today.';
  end if;
  insert into public.talent_contacts (from_id, to_id, project, message) values (me, member, left(trim(coalesce(project, '')), 120), left(trim(message), 1500)) returning talent_contacts.id into id;
  perform private.notify(member, 'listing_contact', me);
  return id;
end $$;

-- 7. Polls and questions ---------------------------------------------------------------------------------------

alter table public.posts
  add column kind text not null default 'post' check (kind in ('post', 'poll', 'question', 'discussion')),
  add column title text check (title is null or char_length(title) between 3 and 140),
  add column closes_at timestamptz,
  add column best_answer_id uuid references public.comments (id) on delete set null;

create table public.poll_options (
  post_id uuid not null references public.posts (id) on delete cascade,
  idx smallint not null check (idx between 0 and 9),
  label text not null check (char_length(label) between 1 and 80),
  primary key (post_id, idx)
);
alter table public.poll_options enable row level security;
create policy "options follow their poll" on public.poll_options for select using (private.can_see_post(post_id));

create table public.poll_votes (
  post_id uuid not null references public.posts (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  idx smallint not null,
  created_at timestamptz not null default now(),
  primary key (post_id, profile_id),
  foreign key (post_id, idx) references public.poll_options (post_id, idx) on delete cascade
);
alter table public.poll_votes enable row level security;
create policy "see your own vote" on public.poll_votes for select using (profile_id = auth.uid());

create function public.create_poll(post uuid, options text[], closes_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.posts; i int := 0; o text;
begin
  select * into p from public.posts x where x.id = post;
  if not found or p.author_id is distinct from auth.uid() then raise exception 'Only the post''s author can add a poll.'; end if;
  if exists (select 1 from public.poll_options x where x.post_id = post) then raise exception 'This post already has a poll.'; end if;
  if cardinality(options) not between 2 and 10 then raise exception 'A poll needs 2 to 10 choices.'; end if;
  if closes_at is not null and (closes_at < now() + interval '5 minutes' or closes_at > now() + interval '90 days') then
    raise exception 'A poll can close between 5 minutes and 90 days from now.';
  end if;
  foreach o in array options loop
    if char_length(trim(o)) not between 1 and 80 then raise exception 'Each choice needs 1 to 80 characters.'; end if;
    insert into public.poll_options (post_id, idx, label) values (post, i, trim(o));
    i := i + 1;
  end loop;
  update public.posts x set kind = 'poll', closes_at = create_poll.closes_at where x.id = post;
end $$;

create function public.vote_in_poll(post uuid, choice int) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.posts;
begin
  if auth.uid() is null then raise exception 'Sign in to vote.'; end if;
  select * into p from public.posts x where x.id = post;
  if not found or p.kind <> 'poll' or not private.can_see_post(post) or p.hidden_at is not null then raise exception 'This poll isn''t available.'; end if;
  if p.space_id is not null and not private.can_participate_in_space(p.space_id) then raise exception 'Join the Space to vote.'; end if;
  if p.closes_at is not null and p.closes_at < now() then raise exception 'This poll has closed.'; end if;
  if not exists (select 1 from public.poll_options o where o.post_id = post and o.idx = choice) then raise exception 'That isn''t one of the choices.'; end if;
  insert into public.poll_votes (post_id, profile_id, idx) values (post, auth.uid(), choice)
    on conflict (post_id, profile_id) do update set idx = excluded.idx, created_at = now();
end $$;

-- Results show once you've voted, once the poll closes, or to its author.
create function public.poll_results(post uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.posts; mine int; showing boolean;
begin
  select * into p from public.posts x where x.id = post;
  if not found or p.kind <> 'poll' or not private.can_see_post(post) then return null; end if;
  select v.idx into mine from public.poll_votes v where v.post_id = post and v.profile_id = auth.uid();
  showing := mine is not null or p.author_id = auth.uid() or (p.closes_at is not null and p.closes_at < now());
  return jsonb_build_object(
    'mine', mine, 'closesAt', p.closes_at, 'closed', p.closes_at is not null and p.closes_at < now(), 'showingResults', showing,
    'total', case when showing then (select count(*) from public.poll_votes v where v.post_id = post) end,
    'options', (select jsonb_agg(jsonb_build_object('idx', o.idx, 'label', o.label,
      'votes', case when showing then (select count(*) from public.poll_votes v where v.post_id = post and v.idx = o.idx) end) order by o.idx)
      from public.poll_options o where o.post_id = post));
end $$;

create table public.answer_votes (
  comment_id uuid not null references public.comments (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, profile_id)
);
alter table public.answer_votes enable row level security;
create policy "see answer votes on posts you can see" on public.answer_votes for select
  using (exists (select 1 from public.comments c where c.id = comment_id));
create policy "vote up answers you can see" on public.answer_votes for insert with check (
  profile_id = auth.uid() and exists (select 1 from public.comments c join public.posts p on p.id = c.post_id
    where c.id = comment_id and p.kind = 'question' and c.author_id <> auth.uid()));
create policy "take back your vote" on public.answer_votes for delete using (profile_id = auth.uid());

create function public.ask_question(post uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.posts x set kind = 'question' where x.id = post and x.author_id = auth.uid() and x.kind = 'post';
  if not found then raise exception 'Only the post''s author can make it a question.'; end if;
end $$;

create function public.choose_best_answer(post uuid, answer uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.posts; who uuid;
begin
  select * into p from public.posts x where x.id = post;
  if not found or p.kind <> 'question' then raise exception 'This isn''t a question.'; end if;
  if p.author_id is distinct from auth.uid() and not private.can_moderate_post(post) then raise exception 'Only the person who asked can choose the best answer.'; end if;
  if answer is not null then
    select c.author_id into who from public.comments c where c.id = answer and c.post_id = post and c.hidden_at is null and c.trashed_at is null;
    if not found then raise exception 'That answer isn''t on this question.'; end if;
  end if;
  update public.posts x set best_answer_id = answer where x.id = post;
  if answer is not null then perform private.notify(who, 'best_answer', auth.uid(), post, answer); end if;
end $$;

-- Answers to a question tell the asker with "answer" instead of "reply".
create or replace function private.notify_question_answer() returns trigger
language plpgsql security definer set search_path = '' as $$
declare asker uuid;
begin
  select p.author_id into asker from public.posts p where p.id = new.post_id and p.kind = 'question';
  if asker is not null then perform private.notify(asker, 'answer', new.author_id, new.post_id, new.id); end if;
  return null;
end $$;
create trigger notify_question_answer after insert on public.comments for each row execute function private.notify_question_answer();

-- The usual reply notice stays for ordinary posts only, so the asker isn't told twice.

create function private.skip_reply_on_questions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'reply' and new.post_id is not null
     and exists (select 1 from public.posts p where p.id = new.post_id and p.kind = 'question') then
    return null;
  end if;
  return new;
end $$;
create trigger skip_reply_on_questions before insert on public.notifications for each row execute function private.skip_reply_on_questions();

-- 8. Resource library ------------------------------------------------------------------------------------------

create table public.resource_categories (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text not null check (char_length(label) between 2 and 40),
  sort_order int not null default 100
);
insert into public.resource_categories (id, label, sort_order) values
  ('agreements', 'Agreements and contracts', 1), ('releases', 'Releases and permissions', 2),
  ('call-sheets', 'Call sheets and schedules', 3), ('budgets', 'Budgets', 4),
  ('guides', 'Guides and checklists', 5), ('templates', 'Templates', 6);
alter table public.resource_categories enable row level security;
create policy "resource categories are public" on public.resource_categories for select using (true);
create policy "the team edits resource categories" on public.resource_categories for all using (private.can_moderate()) with check (private.can_moderate());

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  category_id text not null references public.resource_categories (id),
  min_tier public.tier_id,
  current_version int not null default 0,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  trashed_at timestamptz
);
create table public.resource_versions (
  resource_id uuid not null references public.resources (id) on delete cascade,
  version int not null check (version >= 1),
  file_path text check (file_path is null or file_path ~ '^[a-z0-9-]+/[A-Za-z0-9._ ()-]+$'),
  link_url text check (link_url is null or (char_length(link_url) <= 500 and link_url ~ '^https://')),
  file_name text not null default '' check (char_length(file_name) <= 160),
  size_bytes bigint check (size_bytes is null or size_bytes between 1 and 26214400),
  mime_type text check (mime_type is null or mime_type in ('application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/plain', 'text/csv', 'image/png', 'image/jpeg')),
  note text not null default '' check (char_length(note) <= 300),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (resource_id, version),
  constraint a_file_or_a_link check ((file_path is null) <> (link_url is null))
);
alter table public.resources enable row level security;
alter table public.resource_versions enable row level security;

create function private.can_read_resource(resource uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from public.resources r where r.id = resource and r.trashed_at is null
    and (private.can_moderate() or (private.module_access_for(auth.uid(), 'resources') = 'full' and private.meets_tier(r.min_tier))))
$$;

create policy "see resources (titles for anyone signed in)" on public.resources for select
  using (auth.uid() is not null and private.module_access_for(auth.uid(), 'resources') <> 'locked' and (trashed_at is null or private.is_super_admin()));
create policy "the team adds resources" on public.resources for insert with check (private.can_moderate());
create policy "the team edits resources" on public.resources for update using (private.can_moderate()) with check (private.can_moderate());
create policy "see versions of resources you can open" on public.resource_versions for select using (private.can_read_resource(resource_id));
create policy "the team adds versions" on public.resource_versions for insert with check (private.can_moderate());

create function private.bump_resource_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.version <> (select r.current_version + 1 from public.resources r where r.id = new.resource_id) then
    raise exception 'Add the next version number.';
  end if;
  update public.resources r set current_version = new.version, updated_at = now() where r.id = new.resource_id;
  return null;
end $$;
create trigger bump_resource_version after insert on public.resource_versions for each row execute function private.bump_resource_version();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('resources', 'resources', false, 26214400, array['application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/plain', 'text/csv', 'image/png', 'image/jpeg'])
  on conflict (id) do nothing;
create policy "the team uploads resource files" on storage.objects for insert to authenticated
  with check (bucket_id = 'resources' and private.can_moderate());
create policy "members download resources they can open" on storage.objects for select to authenticated
  using (bucket_id = 'resources' and exists (select 1 from public.resource_versions v where v.file_path = name and private.can_read_resource(v.resource_id)));

-- 9. Discussions -------------------------------------------------------------------------------------------------

create table public.discussion_categories (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 40),
  description text not null default '' check (char_length(description) <= 200),
  position int not null default 100,
  created_at timestamptz not null default now(),
  unique (space_id, name)
);
alter table public.discussion_categories enable row level security;
create policy "see categories of Spaces you can see" on public.discussion_categories for select using (private.can_see_space(space_id));
create policy "Space moderators manage categories" on public.discussion_categories for all
  using (private.can_moderate_space(space_id)) with check (private.can_moderate_space(space_id));

alter table public.posts add column category_id uuid references public.discussion_categories (id) on delete set null;

create function private.check_discussion() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.kind = 'discussion' then
    if new.space_id is null then raise exception 'Discussions live inside a Space.'; end if;
    if new.title is null then raise exception 'A discussion needs a title (3 to 140 characters).'; end if;
  end if;
  if new.category_id is not null and not exists (
    select 1 from public.discussion_categories c where c.id = new.category_id and c.space_id = new.space_id) then
    raise exception 'That category belongs to another Space.';
  end if;
  return new;
end $$;
create trigger check_discussion before insert or update of kind, title, category_id, space_id on public.posts
  for each row execute function private.check_discussion();

-- Thread list for a Space's Discussions tab, newest activity first (invoker: only what the caller can see).
create function public.space_discussions(space uuid, category uuid default null, max_results int default 50)
returns table (post_id uuid, title text, category_id uuid, author_id uuid, created_at timestamptz, replies bigint, last_activity timestamptz, pinned boolean)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.title, p.category_id, p.author_id, p.created_at,
    (select count(*) from public.comments c where c.post_id = p.id),
    greatest(p.created_at, coalesce((select max(c.created_at) from public.comments c where c.post_id = p.id), p.created_at)),
    p.pinned
  from public.posts p
  where p.space_id = space and p.kind = 'discussion' and (category is null or p.category_id = category)
  order by p.pinned desc, 7 desc
  limit least(greatest(max_results, 1), 200)
$$;

-- 4. Search (after everything it reads) --------------------------------------------------------------------------

create index posts_search on public.posts using gin (to_tsvector('simple', coalesce(title, '') || ' ' || body));
create index events_search on public.events using gin (to_tsvector('simple', title || ' ' || summary || ' ' || location));
create index projects_search on public.projects using gin (to_tsvector('simple', title || ' ' || summary));

create function public.search(q text, kinds text[] default null, max_per_kind int default 8) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  term text := left(trim(coalesce(q, '')), 120);
  tsq tsquery;
  lim int := least(greatest(coalesce(max_per_kind, 8), 1), 30);
  want text[] := coalesce(kinds, array['posts', 'members', 'spaces', 'events', 'projects', 'resources', 'tags']);
  like_term text;
  result jsonb;
  part jsonb;
begin
  result := jsonb_build_object('query', term);
  if char_length(term) < 2 then return result; end if;
  tsq := websearch_to_tsquery('simple', term);
  like_term := '%' || replace(replace(replace(term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  -- Each part is its own statement, so a signed-out visitor never touches what they can't read.
  if 'posts' = any (want) then
    select coalesce(jsonb_agg(x), '[]') into part from (
      select p.id, p.kind, p.title, left(p.body, 200) body, p.space_id "spaceId", p.author_id "authorId", p.created_at "createdAt"
      from public.posts p
      where p.hidden_at is null and (to_tsvector('simple', coalesce(p.title, '') || ' ' || p.body) @@ tsq or p.body ilike like_term)
      order by ts_rank(to_tsvector('simple', coalesce(p.title, '') || ' ' || p.body), tsq) desc, p.created_at desc limit lim) x;
    result := result || jsonb_build_object('posts', part);
  end if;
  if 'members' = any (want) and auth.uid() is not null then
    select coalesce(jsonb_agg(x), '[]') into part from (
      select p.id, p.handle::text handle, p.display_name "displayName", p.avatar
      from public.profiles p
      where p.deleted_at is null and (p.display_name ilike like_term or p.handle::text ilike like_term)
      order by (p.display_name ilike term || '%') desc, p.display_name limit lim) x;
    result := result || jsonb_build_object('members', part);
  end if;
  if 'spaces' = any (want) then
    select coalesce(jsonb_agg(x), '[]') into part from (
      select s.id, s.slug::text slug, s.name, s.tagline from public.spaces s
      where s.name ilike like_term or s.tagline ilike like_term order by s.name limit lim) x;
    result := result || jsonb_build_object('spaces', part);
  end if;
  if 'events' = any (want) and auth.uid() is not null then
    select coalesce(jsonb_agg(x), '[]') into part from (
      select e.id, e.title, e.kind, e.starts_at "startsAt", e.location from public.events e
      where to_tsvector('simple', e.title || ' ' || e.summary || ' ' || e.location) @@ tsq or e.title ilike like_term
      order by (e.starts_at >= now()) desc, abs(extract(epoch from e.starts_at - now())) limit lim) x;
    result := result || jsonb_build_object('events', part);
  end if;
  if 'projects' = any (want) and auth.uid() is not null then
    select coalesce(jsonb_agg(x), '[]') into part from (
      select pr.id, pr.title, pr.kind, pr.summary from public.projects pr
      where to_tsvector('simple', pr.title || ' ' || pr.summary) @@ tsq or pr.title ilike like_term
      order by pr.created_at desc limit lim) x;
    result := result || jsonb_build_object('projects', part);
  end if;
  if 'resources' = any (want) and auth.uid() is not null then
    select coalesce(jsonb_agg(x), '[]') into part from (
      select r.id, r.title, r.category_id "categoryId" from public.resources r
      where r.trashed_at is null and (r.title ilike like_term or r.description ilike like_term) order by r.title limit lim) x;
    result := result || jsonb_build_object('resources', part);
  end if;
  if 'tags' = any (want) then
    select coalesce(jsonb_agg(x), '[]') into part from (
      select pt.tag::text tag, count(*) uses from public.post_tags pt
      where pt.tag::text ilike ltrim(term, '#') || '%' group by pt.tag order by 2 desc limit lim) x;
    result := result || jsonb_build_object('tags', part);
  end if;
  return result;
end $$;

-- 10. Discovery ------------------------------------------------------------------------------------------------

create table public.discovery_settings (
  id boolean primary key default true check (id),
  sections jsonb not null default '[
    {"id":"welcome","title":"Getting started","hidden":false},
    {"id":"events","title":"Upcoming events and workshops","hidden":false},
    {"id":"near","title":"Members near you","hidden":false},
    {"id":"calls","title":"Open calls for actors and crew","hidden":false},
    {"id":"posts","title":"Top posts this week","hidden":false},
    {"id":"spaces","title":"New Spaces","hidden":false}
  ]'::jsonb check (jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) <= 12),
  updated_at timestamptz not null default now()
);
insert into public.discovery_settings default values;
alter table public.discovery_settings enable row level security;
create policy "discovery settings are readable" on public.discovery_settings for select using (true);

create function public.save_discovery_settings(sections jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare item jsonb;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can change Discovery.'; end if;
  if jsonb_typeof(sections) <> 'array' or jsonb_array_length(sections) > 12 then raise exception 'Discovery holds up to 12 sections.'; end if;
  for item in select * from jsonb_array_elements(sections) loop
    if char_length(coalesce(item->>'title', '')) not between 2 and 60 then raise exception 'Each section needs a title (2 to 60 characters).'; end if;
    if item->>'id' is null then raise exception 'Each section needs an id.'; end if;
  end loop;
  if (select count(*) from jsonb_array_elements(sections) e where not coalesce((e->>'hidden')::boolean, false)) > 8 then
    raise exception 'Discovery shows up to 8 sections. Hide one first.';
  end if;
  update public.discovery_settings d set sections = save_discovery_settings.sections, updated_at = now() where d.id;
  perform private.write_audit('site', 'Changed the Discovery sections');
end $$;

-- Members near you, by the city a member chose to show (never device location), optionally by role.
create function public.members_near(role text default null, max_results int default 12)
returns table (id uuid, handle text, display_name text, avatar jsonb, location text)
language sql stable security definer set search_path = '' as $$
  with me as (select p.location from public.profiles p where p.id = auth.uid())
  select p.id, p.handle::text, p.display_name, p.avatar, p.location
  from public.profiles p join public.account_settings s on s.profile_id = p.id, me
  where auth.uid() is not null and p.id <> auth.uid() and p.deleted_at is null and not private.is_trashed_profile(p.id)
    and not private.is_ai_account(p.id) and s.show_location and char_length(trim(me.location)) >= 2
    and lower(split_part(p.location, ',', 1)) = lower(split_part(me.location, ',', 1))
    and (role is null or exists (select 1 from public.profile_roles pr where pr.profile_id = p.id and pr.role_id = role))
  order by p.display_name
  limit least(greatest(max_results, 1), 50)
$$;

-- 11. Weekly digest (server job; queues emails only) ---------------------------------------------------------------

create table public.digest_runs (
  id bigint generated always as identity primary key,
  week_of date not null unique,
  queued int not null default 0,
  ran_at timestamptz not null default now()
);
alter table public.digest_runs enable row level security;
create policy "the Super Admin sees digest runs" on public.digest_runs for select using (private.is_super_admin());

create function public.queue_weekly_digest() returns int
language plpgsql security definer set search_path = '' as $$
declare week date := date_trunc('week', now())::date; n int := 0; r record; top jsonb; upcoming jsonb;
begin
  if exists (select 1 from public.digest_runs d where d.week_of = week) then return 0; end if;
  for r in
    select p.id, p.display_name from public.profiles p join public.account_settings s on s.profile_id = p.id
    where s.email_digest = 'weekly' and p.deleted_at is null and not private.is_trashed_profile(p.id) and not private.is_ai_account(p.id)
  loop
    -- Only posts and events that member could see: public or members-only posts, and Spaces they belong to.
    select coalesce(jsonb_agg(x), '[]') into top from (
      select po.id, left(regexp_replace(po.body, '\s+', ' ', 'g'), 140) excerpt,
        (select count(*) from public.reactions re where re.post_id = po.id) + (select count(*) from public.comments c where c.post_id = po.id) score
      from public.posts po
      where po.created_at > now() - interval '7 days' and po.hidden_at is null and po.trashed_at is null and po.author_id <> r.id
        and not private.is_trashed_profile(po.author_id)
        and (po.visibility in ('public', 'members') and (po.space_id is null or private.space_visibility_of(po.space_id) in ('public', 'members'))
             or (po.space_id is not null and exists (select 1 from public.space_members m where m.space_id = po.space_id and m.profile_id = r.id)
                 and private.space_visibility_of(po.space_id) is not null))
      order by score desc, po.created_at desc limit 5) x;
    select coalesce(jsonb_agg(x), '[]') into upcoming from (
      select e.id, e.title, e.starts_at "startsAt", e.location from public.events e
      where e.starts_at between now() and now() + interval '14 days' and e.trashed_at is null and e.status = 'scheduled'
        and (e.space_id is null or private.space_visibility_of(e.space_id) in ('public', 'members')
             or exists (select 1 from public.space_members m where m.space_id = e.space_id and m.profile_id = r.id))
      order by e.starts_at limit 5) x;
    if jsonb_array_length(top) + jsonb_array_length(upcoming) = 0 then continue; end if;
    insert into public.email_outbox (template, profile_id, data)
      values ('weekly_digest', r.id, jsonb_build_object('firstName', split_part(r.display_name, ' ', 1), 'posts', top, 'events', upcoming, 'weekOf', week));
    n := n + 1;
  end loop;
  insert into public.digest_runs (week_of, queued) values (week, n);
  return n;
end $$;

-- Trash and retention cover the new tables: a trashed post takes its poll, tags and saves out of view with it.
create policy "trashed resources stay with the Super Admin" on public.resources as restrictive for select
  using (trashed_at is null or private.is_super_admin());

-- Grants -----------------------------------------------------------------------------------------------------------

grant select on public.saved_posts, public.post_tags, public.event_rsvps, public.talent_listings, public.talent_contacts,
  public.poll_options, public.poll_votes, public.answer_votes, public.resource_categories, public.resources,
  public.resource_versions, public.discussion_categories, public.discovery_settings, public.digest_runs to authenticated;
grant select on public.post_tags, public.poll_options, public.resource_categories, public.discussion_categories, public.discovery_settings to anon;
grant insert, delete on public.saved_posts, public.answer_votes to authenticated;
grant insert, update, delete on public.event_rsvps, public.talent_listings, public.discussion_categories, public.resource_categories to authenticated;
grant update on public.talent_contacts to authenticated;
grant insert, update on public.resources to authenticated;
grant insert on public.resource_versions to authenticated;

revoke execute on function public.my_talent_access(), public.popular_tags(int), public.event_attendance(uuid), public.find_talent(text, text, text, text, boolean, int),
  public.contact_listing(uuid, text, text), public.create_poll(uuid, text[], timestamptz), public.vote_in_poll(uuid, int),
  public.poll_results(uuid), public.ask_question(uuid), public.choose_best_answer(uuid, uuid), public.space_discussions(uuid, uuid, int),
  public.search(text, text[], int), public.save_discovery_settings(jsonb), public.members_near(text, int), public.queue_weekly_digest()
  from public, anon, authenticated;
grant execute on function public.popular_tags(int), public.event_attendance(uuid), public.poll_results(uuid),
  public.space_discussions(uuid, uuid, int), public.search(text, text[], int) to anon, authenticated;
grant execute on function public.my_talent_access(), public.find_talent(text, text, text, text, boolean, int), public.contact_listing(uuid, text, text),
  public.create_poll(uuid, text[], timestamptz), public.vote_in_poll(uuid, int), public.ask_question(uuid),
  public.choose_best_answer(uuid, uuid), public.save_discovery_settings(jsonb), public.members_near(text, int) to authenticated;
grant execute on function public.queue_weekly_digest() to service_role;
