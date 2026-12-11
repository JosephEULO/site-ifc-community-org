-- Phase 2, milestone 9: community features II (plan item 9, sections 2l and 5a).
--
--   1. Direct messages between two members. "Who can message me" (everyone, people I share a Space with, nobody)
--      is kept, except that anyone may answer someone who wrote to them first. Members can block each other.
--      Limits: 30 messages every 10 minutes and 20 new conversations a day. AI accounts can't be messaged yet.
--   2. The Lounge chat: one live room everyone signed in can read and write, 10 messages a minute each.
--      Community moderators hide messages there like posts.
--   3. Reporting a chat message (Lounge or direct). Moderators see only the reported words, never a whole
--      private conversation.
--   4. Projects & Challenges pages: the team, and asking to join (the owner accepts or declines).
--   5. Casting calls (Filmmaker tier and up post them, Talent tier and up apply) and the Job board (paid gigs and
--      crew calls: Filmmaker tier and up post them, every member can apply; a rate is always required). One
--      applications table serves both. Applicants and posters see each application; nobody else does.
--   6. Rough Cuts (Filmmaker tier and up share a work in progress for feedback, choosing who may watch) and the
--      Screening room (finished films; a community moderator lists each one before members see it). Films are
--      embedded YouTube or Vimeo links only, never uploads, and every submission confirms the rights and the consent
--      of the people on screen. Members leave feedback (optionally at a time code), vote once per Screening room film,
--      and the Super Admin gives awards.
--   7. New notification kinds that carry a link inside the site, and a "New messages" notification setting.
--
-- Hard rules kept: nothing here grants Lab access, a tier or a role; members never upload video or audio; trashed
-- members' messages, calls, jobs and films stay hidden; deleting an account removes what that person wrote here.

-- 0. Module switches, tier rules, notifications ----------------------------------------------------------------

insert into public.community_modules (id, enabled) values
  ('lounge_chat', true), ('casting', true), ('jobs', true), ('rough_cuts', true), ('screening', true)
  on conflict (id) do nothing;
insert into public.module_access (module_id, rule) values
  ('jobs', '{"kind":"min","tier":"community","below":"locked"}'::jsonb),
  ('rough_cuts', '{"kind":"min","tier":"community","below":"locked"}'::jsonb),
  ('screening', '{"kind":"min","tier":"community","below":"locked"}'::jsonb)
  on conflict (module_id) do nothing;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted',
  'event_update', 'waitlist_spot', 'answer', 'best_answer', 'listing_contact', 'space_post',
  'message', 'application', 'application_update', 'join_request', 'join_answer', 'film_feedback', 'film_review', 'film_award'));
-- Where the notification leads, inside the site only (for example /casting/<id>).
alter table public.notifications add column link text check (link is null or (char_length(link) <= 200 and link ~ '^/[A-Za-z0-9/_-]*$'));

alter table public.account_settings add column notify_messages boolean not null default true;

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
      else true
    end
    from public.account_settings s where s.profile_id = recipient), true)
$$;

-- A notification that leads to a page. detail stays a short fixed word, never the member's own words.
create function private.notify_link(recipient uuid, what text, actor uuid, link text, detail text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (profile_id, kind, actor_id, link, detail)
  select recipient, what, actor, link, detail
  where recipient is not null and recipient is distinct from actor
    and exists (select 1 from public.profiles p where p.id = recipient and p.deleted_at is null)
    and private.wants_notice(recipient, what)
$$;

-- Someone who can use the site right now: signed in, not deleted, not in the trash.
create function private.is_active_member(who uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = who and p.deleted_at is null and p.trashed_at is null)
$$;

-- 1. Direct messages ---------------------------------------------------------------------------------------------

create table public.member_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.member_blocks enable row level security;
create policy "see who you blocked" on public.member_blocks for select using (blocker_id = auth.uid());

create function private.blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_blocks x where (x.blocker_id = a and x.blocked_id = b) or (x.blocker_id = b and x.blocked_id = a))
$$;

-- Two members, one conversation: pair_key is the two ids in order, so a second one can't start.
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  pair_key text not null unique,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create table public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz,
  -- Archived from this member's list; a new message brings it back.
  hidden_at timestamptz,
  primary key (conversation_id, profile_id)
);
create index conversation_members_mine on public.conversation_members (profile_id);
create table public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp(),
  -- Hidden by a moderator after a report: gone for both people.
  hidden_at timestamptz
);
create index direct_messages_in_order on public.direct_messages (conversation_id, created_at);
create index direct_messages_by_sender on public.direct_messages (sender_id, created_at);

create function private.in_conversation(conversation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members m where m.conversation_id = conversation and m.profile_id = auth.uid())
$$;

alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.direct_messages enable row level security;
create policy "see your conversations" on public.conversations for select using (private.in_conversation(id));
create policy "see who is in your conversations" on public.conversation_members for select using (private.in_conversation(conversation_id));
create policy "read your conversations" on public.direct_messages for select using (private.in_conversation(conversation_id) and hidden_at is null);

-- Whether actor may write to target: the target's "Who can message me", unless the target wrote to actor first.
create function private.can_message(actor uuid, target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when actor is null or target is null or actor = target then false
    when not private.is_active_member(actor) or not private.is_active_member(target) then false
    when private.is_ai_account(target) or private.blocked_between(actor, target) then false
    when exists (
      select 1 from public.conversations c join public.direct_messages d on d.conversation_id = c.id
      where c.pair_key = least(actor::text, target::text) || ':' || greatest(actor::text, target::text) and d.sender_id = target) then true
    else case coalesce((select s.who_can_message from public.account_settings s where s.profile_id = target), 'shared')
      when 'everyone' then true
      when 'nobody' then false
      else exists (
        select 1 from public.space_members a
        join public.space_members b on b.space_id = a.space_id
        join public.spaces sp on sp.id = a.space_id
        where a.profile_id = actor and b.profile_id = target and sp.kind <> 'lounge')
    end
  end
$$;

create function public.can_message_member(member uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.module_access_for(auth.uid(), 'messages') = 'full' and private.can_message(auth.uid(), member)
$$;

create function public.send_direct_message(member uuid, body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); words text := btrim(coalesce(body, '')); key text; conv uuid; is_new boolean := false; earlier_unread boolean;
begin
  if me is null then raise exception 'Sign in to send messages.'; end if;
  if private.module_access_for(me, 'messages') <> 'full' then raise exception 'Messages aren''t part of your membership.'; end if;
  if member = me then raise exception 'You can''t message yourself.'; end if;
  if char_length(words) = 0 then raise exception 'Write a message first.'; end if;
  if char_length(words) > 2000 then raise exception 'Keep a message to 2,000 characters.'; end if;
  if not private.can_message(me, member) then raise exception 'This member isn''t taking messages from you.'; end if;
  if (select count(*) from public.direct_messages d where d.sender_id = me and d.created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'You''re sending messages very fast. Wait a few minutes and try again.';
  end if;
  key := least(me::text, member::text) || ':' || greatest(me::text, member::text);
  select c.id into conv from public.conversations c where c.pair_key = key;
  if conv is null then
    if (select count(*) from public.conversations c join public.conversation_members m on m.conversation_id = c.id and m.profile_id = me
        where c.created_at > now() - interval '1 day'
          and (select d.sender_id from public.direct_messages d where d.conversation_id = c.id order by d.created_at limit 1) = me) >= 20 then
      raise exception 'You''ve started 20 conversations today. Try again tomorrow.';
    end if;
    insert into public.conversations (pair_key) values (key) returning id into conv;
    insert into public.conversation_members (conversation_id, profile_id, last_read_at) values (conv, me, now()), (conv, member, null);
    is_new := true;
  end if;
  -- One notification per unread stretch, not one per message.
  select exists (
    select 1 from public.direct_messages d join public.conversation_members m on m.conversation_id = d.conversation_id and m.profile_id = member
    where d.conversation_id = conv and d.sender_id = me and d.hidden_at is null and (m.last_read_at is null or d.created_at > m.last_read_at)) into earlier_unread;
  insert into public.direct_messages (conversation_id, sender_id, body) values (conv, me, words);
  update public.conversations set last_message_at = now() where id = conv;
  update public.conversation_members set hidden_at = null where conversation_id = conv;
  update public.conversation_members set last_read_at = clock_timestamp() where conversation_id = conv and profile_id = me;
  if is_new or not earlier_unread then perform private.notify_link(member, 'message', me, '/messages/' || conv::text); end if;
  return conv;
end $$;

create function public.mark_conversation_read(conversation uuid) returns void
language sql security definer set search_path = '' as $$
  update public.conversation_members set last_read_at = clock_timestamp() where conversation_id = conversation and profile_id = auth.uid();
  update public.notifications set read_at = now()
    where profile_id = auth.uid() and kind = 'message' and read_at is null and link = '/messages/' || conversation::text;
$$;

create function public.archive_conversation(conversation uuid, archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.in_conversation(conversation) then raise exception 'That conversation isn''t yours.'; end if;
  update public.conversation_members set hidden_at = case when archived then now() else null end
    where conversation_id = conversation and profile_id = auth.uid();
end $$;

-- Your conversations, newest first, with the other person, the last message and how many you haven't read.
create function public.my_conversations(include_archived boolean default false) returns table (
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

create function public.block_member(member uuid, blocked boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if member = me then raise exception 'You can''t block yourself.'; end if;
  if blocked then
    if not exists (select 1 from public.profiles p where p.id = member) then raise exception 'That member isn''t here.'; end if;
    insert into public.member_blocks (blocker_id, blocked_id) values (me, member) on conflict do nothing;
  else
    delete from public.member_blocks where blocker_id = me and blocked_id = member;
  end if;
end $$;

-- 2. The Lounge chat -----------------------------------------------------------------------------------------------

create table public.lounge_messages (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default clock_timestamp(),
  hidden_at timestamptz,
  hidden_by uuid references public.profiles (id) on delete set null
);
create index lounge_messages_newest on public.lounge_messages (created_at desc);
alter table public.lounge_messages enable row level security;
create policy "everyone signed in reads the Lounge chat" on public.lounge_messages for select
  using (auth.uid() is not null and (hidden_at is null or private.can_moderate()));
create policy "trashed members' Lounge messages are hidden" on public.lounge_messages as restrictive for select
  using (not private.is_trashed_profile(author_id));

create function public.post_lounge_message(body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); words text := btrim(coalesce(body, '')); id uuid;
begin
  if me is null then raise exception 'Sign in to chat in the Lounge.'; end if;
  if not private.is_active_member(me) then raise exception 'Your account can''t chat right now.'; end if;
  if char_length(words) = 0 then raise exception 'Write a message first.'; end if;
  if char_length(words) > 1000 then raise exception 'Keep a Lounge message to 1,000 characters.'; end if;
  if (select count(*) from public.lounge_messages m where m.author_id = me and m.created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Slow down a little: 10 Lounge messages a minute at most.';
  end if;
  insert into public.lounge_messages (author_id, body) values (me, words) returning lounge_messages.id into id;
  return id;
end $$;

create function public.hide_lounge_message(message uuid, hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_moderate() then raise exception 'Only community moderators can hide Lounge messages.'; end if;
  update public.lounge_messages set hidden_at = case when hidden then now() else null end, hidden_by = case when hidden then auth.uid() else null end
    where id = message;
  if not found then raise exception 'That message isn''t here.'; end if;
  perform private.write_audit('content', case when hidden then 'Hid a Lounge chat message' else 'Restored a Lounge chat message' end);
end $$;

-- 3. Reporting chat messages ----------------------------------------------------------------------------------

create table public.message_reports (
  id uuid primary key default gen_random_uuid(),
  lounge_message_id uuid references public.lounge_messages (id) on delete cascade,
  direct_message_id uuid references public.direct_messages (id) on delete cascade,
  reporter_id uuid references public.profiles (id) on delete set null,
  author_id uuid references public.profiles (id) on delete set null,
  -- The reported words only: moderators never see the rest of a private conversation.
  body text not null,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'other')),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  created_at timestamptz not null default clock_timestamp(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  constraint one_message check ((lounge_message_id is null) <> (direct_message_id is null)),
  constraint something_else_needs_a_note check (reason <> 'other' or char_length(btrim(note)) > 0),
  constraint resolved_when_closed check ((status = 'open') = (resolved_at is null))
);
create unique index message_reports_one_open on public.message_reports (reporter_id, lounge_message_id, direct_message_id) nulls not distinct where status = 'open';
alter table public.message_reports enable row level security;
create policy "moderators see chat reports" on public.message_reports for select using (private.can_moderate());

create function public.report_message(lounge_message uuid, direct_message uuid, reason text, note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); words text; author uuid; id uuid;
begin
  if me is null then raise exception 'Sign in to report a message.'; end if;
  if (lounge_message is null) = (direct_message is null) then raise exception 'Report one message at a time.'; end if;
  if lounge_message is not null then
    select m.body, m.author_id into words, author from public.lounge_messages m where m.id = lounge_message and m.hidden_at is null;
  else
    select d.body, d.sender_id into words, author from public.direct_messages d
      where d.id = direct_message and d.hidden_at is null
        and exists (select 1 from public.conversation_members m where m.conversation_id = d.conversation_id and m.profile_id = me);
  end if;
  if words is null then raise exception 'That message isn''t here.'; end if;
  if author = me then raise exception 'That''s your own message.'; end if;
  if reason is null or reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'other') then raise exception 'Choose a reason.'; end if;
  if reason = 'other' and char_length(btrim(coalesce(note, ''))) = 0 then raise exception 'Say a few words about what''s wrong.'; end if;
  if exists (select 1 from public.message_reports r where r.reporter_id = me and r.status = 'open'
      and r.lounge_message_id is not distinct from lounge_message and r.direct_message_id is not distinct from direct_message) then
    raise exception 'You already reported this message. Moderators will look at it.';
  end if;
  insert into public.message_reports (lounge_message_id, direct_message_id, reporter_id, author_id, body, reason, note)
    values (lounge_message, direct_message, me, author, words, reason, left(btrim(coalesce(note, '')), 500)) returning message_reports.id into id;
  return id;
end $$;

-- The open chat reports, oldest first, each message once with all its reports.
create function public.chat_report_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_moderate() then raise exception 'Only community moderators can see chat reports.'; end if;
  return coalesce((
    select jsonb_agg(item order by first_at) from (
      select jsonb_build_object(
        'loungeMessageId', r.lounge_message_id, 'directMessageId', r.direct_message_id,
        'where', case when r.lounge_message_id is null then 'direct' else 'lounge' end,
        'author', (select jsonb_build_object('id', p.id, 'handle', p.handle, 'displayName', p.display_name, 'avatar', p.avatar) from public.profiles p where p.id = min(r.author_id::text)::uuid),
        'body', min(r.body),
        'reports', jsonb_agg(jsonb_build_object('id', r.id, 'reason', r.reason, 'note', r.note, 'createdAt', r.created_at) order by r.created_at)) as item,
        min(r.created_at) as first_at
      from public.message_reports r where r.status = 'open'
      group by r.lounge_message_id, r.direct_message_id) q), '[]'::jsonb);
end $$;

create function public.resolve_chat_report(lounge_message uuid, direct_message uuid, action text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.can_moderate() then raise exception 'Only community moderators can resolve chat reports.'; end if;
  if action not in ('hide', 'dismiss') then raise exception 'Choose hide or leave up.'; end if;
  if action = 'hide' then
    if lounge_message is not null then
      update public.lounge_messages set hidden_at = now(), hidden_by = auth.uid() where id = lounge_message;
    else
      update public.direct_messages set hidden_at = now() where id = direct_message;
    end if;
  end if;
  update public.message_reports set status = case when action = 'hide' then 'actioned' else 'dismissed' end, resolved_at = now(), resolved_by = auth.uid()
    where status = 'open' and lounge_message_id is not distinct from lounge_message and direct_message_id is not distinct from direct_message;
  get diagnostics n = row_count;
  perform private.write_audit('content', case when action = 'hide' then 'Hid a reported chat message' else 'Left a reported chat message up' end);
  return n;
end $$;

-- 4. Projects & Challenges: the team, and asking to join ----------------------------------------------------------

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default '' check (char_length(role) <= 80),
  joined_at timestamptz not null default now(),
  primary key (project_id, profile_id)
);
alter table public.project_members enable row level security;
create policy "the team shows with its project" on public.project_members for select
  using (exists (select 1 from public.projects p where p.id = project_id));

create table public.project_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  requester_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (char_length(role) between 2 and 80),
  message text not null check (char_length(message) between 10 and 1000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default clock_timestamp(),
  answered_at timestamptz
);
create unique index project_requests_one_pending on public.project_requests (project_id, requester_id) where status = 'pending';
alter table public.project_requests enable row level security;
create policy "requesters and owners see join requests" on public.project_requests for select
  using (requester_id = auth.uid() or private.is_super_admin()
    or exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));

create function private.owns_project(project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin() or exists (select 1 from public.projects p where p.id = project and p.owner_id = auth.uid() and p.trashed_at is null)
$$;

create function public.request_to_join(project uuid, role text, message text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p public.projects; id uuid;
begin
  if me is null then raise exception 'Sign in to ask to join.'; end if;
  if private.module_access_for(me, 'projects') <> 'full' then raise exception 'Joining projects starts at the Aspiring Storyteller tier.'; end if;
  select * into p from public.projects x where x.id = project and x.trashed_at is null;
  if p.id is null then raise exception 'That project isn''t here.'; end if;
  if p.status <> 'open' then raise exception 'This project isn''t taking people right now.'; end if;
  if p.owner_id = me or exists (select 1 from public.project_members m where m.project_id = project and m.profile_id = me) then raise exception 'You''re already on this team.'; end if;
  if char_length(btrim(coalesce(role, ''))) < 2 then raise exception 'Say which role you''d like to take on.'; end if;
  if char_length(btrim(coalesce(message, ''))) < 10 then raise exception 'Write a few words about yourself (10 characters or more).'; end if;
  if exists (select 1 from public.project_requests r where r.project_id = project and r.requester_id = me and r.status = 'pending') then
    raise exception 'You already asked to join. The owner will answer.';
  end if;
  if (select count(*) from public.project_requests r where r.requester_id = me and r.created_at > now() - interval '1 day') >= 20 then
    raise exception 'You''ve asked to join 20 projects today. Try again tomorrow.';
  end if;
  insert into public.project_requests (project_id, requester_id, role, message)
    values (project, me, left(btrim(role), 80), left(btrim(message), 1000)) returning project_requests.id into id;
  perform private.notify_link(p.owner_id, 'join_request', me, '/projects/' || project::text);
  return id;
end $$;

create function public.answer_join_request(request uuid, accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.project_requests;
begin
  select * into r from public.project_requests x where x.id = request;
  if r.id is null or not private.owns_project(r.project_id) then raise exception 'That request isn''t yours to answer.'; end if;
  if r.status <> 'pending' then raise exception 'That request was already answered.'; end if;
  update public.project_requests set status = case when accept then 'accepted' else 'declined' end, answered_at = now() where id = request;
  if accept then
    insert into public.project_members (project_id, profile_id, role) values (r.project_id, r.requester_id, r.role) on conflict do nothing;
  end if;
  perform private.notify_link(r.requester_id, 'join_answer', auth.uid(), '/projects/' || r.project_id::text, case when accept then 'accepted' else 'declined' end);
end $$;

create function public.withdraw_join_request(request uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.project_requests set status = 'withdrawn', answered_at = now() where id = request and requester_id = auth.uid() and status = 'pending';
  if not found then raise exception 'There''s no open request to withdraw.'; end if;
end $$;

-- The owner removes someone, or a member leaves.
create function public.leave_project(project uuid, member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if member is distinct from auth.uid() and not private.owns_project(project) then raise exception 'Only the owner can remove people from the team.'; end if;
  delete from public.project_members where project_id = project and profile_id = member;
  if not found then raise exception 'That person isn''t on the team.'; end if;
end $$;

-- 5. Casting calls, the Job board and applications ----------------------------------------------------------------

create table public.casting_calls (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects (id) on delete cascade,
  title text not null check (char_length(title) between 3 and 100),
  role_name text not null check (char_length(role_name) between 2 and 80),
  description text not null check (char_length(description) between 10 and 3000),
  paid boolean not null default false,
  pay text not null default '' check (char_length(pay) <= 120),
  shoot_dates text not null default '' check (char_length(shoot_dates) <= 120),
  location text not null default '' check (char_length(location) <= 100),
  remote boolean not null default false,
  apply_by date,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint paid_says_how_much check (not paid or char_length(btrim(pay)) >= 2)
);
create index casting_calls_open on public.casting_calls (created_at desc) where status = 'open';
alter table public.casting_calls enable row level security;
create policy "members see casting calls" on public.casting_calls for select
  using (auth.uid() is not null and private.module_access_for(auth.uid(), 'projects') <> 'locked'
    and (project_id is null or exists (select 1 from public.projects p where p.id = project_id)));
create policy "trashed members' casting calls are hidden" on public.casting_calls as restrictive for select
  using (not private.is_trashed_profile(created_by));

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 100),
  kind text not null check (kind in ('gig', 'crew_call')),
  department text not null default '' check (char_length(department) <= 60),
  rate text not null check (char_length(btrim(rate)) between 2 and 120),
  dates text not null default '' check (char_length(dates) <= 120),
  location text not null default '' check (char_length(location) <= 100),
  remote boolean not null default false,
  description text not null check (char_length(description) between 10 and 4000),
  apply_by date,
  status text not null default 'open' check (status in ('open', 'filled', 'closed')),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_open on public.jobs (created_at desc) where status = 'open';
alter table public.jobs enable row level security;
create policy "members see the job board" on public.jobs for select
  using (auth.uid() is not null and private.module_access_for(auth.uid(), 'jobs') <> 'locked');
create policy "trashed members' jobs are hidden" on public.jobs as restrictive for select
  using (not private.is_trashed_profile(created_by));

-- Shared checks for a casting call or a job, from the JSON the app sends.
create function private.posting_problems(kind text, d jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare problems text[] := '{}'; t int := char_length(btrim(coalesce(d->>'title', ''))); descr int := char_length(btrim(coalesce(d->>'description', '')));
begin
  if t < 3 or t > 100 then problems := problems || 'Give it a title of 3 to 100 characters.'::text; end if;
  if descr < 10 then problems := problems || 'Describe it in 10 characters or more.'::text; end if;
  if descr > (case when kind = 'job' then 4000 else 3000 end) then problems := problems || 'The description is too long.'::text; end if;
  if char_length(coalesce(d->>'location', '')) > 100 then problems := problems || 'Keep the location to 100 characters.'::text; end if;
  if d ? 'applyBy' and d->>'applyBy' is not null and (d->>'applyBy') !~ '^\d{4}-\d{2}-\d{2}$' then problems := problems || 'Pick a closing date.'::text; end if;
  if kind = 'casting' then
    if char_length(btrim(coalesce(d->>'roleName', ''))) not between 2 and 80 then problems := problems || 'Name the role (2 to 80 characters).'::text; end if;
    if coalesce((d->>'paid')::boolean, false) and char_length(btrim(coalesce(d->>'pay', ''))) < 2 then problems := problems || 'Say what a paid role pays.'::text; end if;
  else
    if coalesce(d->>'kind', '') not in ('gig', 'crew_call') then problems := problems || 'Choose paid gig or crew call.'::text; end if;
    if char_length(btrim(coalesce(d->>'rate', ''))) not between 2 and 120 then problems := problems || 'Every job on the board says what it pays.'::text; end if;
    if btrim(coalesce(d->>'rate', '')) ~* '^(unpaid|none|free|0|\$0|deferred|credit|copy)$' then problems := problems || 'The Job board is for paid work. Post unpaid roles as a project instead.'::text; end if;
  end if;
  return problems;
end $$;

create function public.save_casting_call(call uuid, d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); project uuid := private.try_uuid(d->>'projectId'); c public.casting_calls; id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  perform private.raise_problems(private.posting_problems('casting', d));
  if call is null then
    if not private.meets_tier('filmmaker') then raise exception 'Posting casting calls starts at the Filmmaker tier.'; end if;
    if project is not null and not private.owns_project(project) then raise exception 'You can only add casting calls to your own projects.'; end if;
    insert into public.casting_calls (project_id, title, role_name, description, paid, pay, shoot_dates, location, remote, apply_by)
    values (project, btrim(d->>'title'), btrim(d->>'roleName'), btrim(d->>'description'), coalesce((d->>'paid')::boolean, false),
      left(btrim(coalesce(d->>'pay', '')), 120), left(btrim(coalesce(d->>'shootDates', '')), 120), left(btrim(coalesce(d->>'location', '')), 100),
      coalesce((d->>'remote')::boolean, false), (d->>'applyBy')::date)
    returning casting_calls.id into id;
    return id;
  end if;
  select * into c from public.casting_calls x where x.id = call;
  if c.id is null or (c.created_by is distinct from me and not private.is_super_admin()) then raise exception 'That casting call isn''t yours to edit.'; end if;
  update public.casting_calls set title = btrim(d->>'title'), role_name = btrim(d->>'roleName'), description = btrim(d->>'description'),
    paid = coalesce((d->>'paid')::boolean, false), pay = left(btrim(coalesce(d->>'pay', '')), 120), shoot_dates = left(btrim(coalesce(d->>'shootDates', '')), 120),
    location = left(btrim(coalesce(d->>'location', '')), 100), remote = coalesce((d->>'remote')::boolean, false), apply_by = (d->>'applyBy')::date,
    status = case when d->>'status' in ('open', 'closed') then d->>'status' else status end, updated_at = now()
  where casting_calls.id = call;
  return call;
end $$;

create function public.save_job(job uuid, d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); j public.jobs; id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  perform private.raise_problems(private.posting_problems('job', d));
  if job is null then
    if not private.meets_tier('filmmaker') then raise exception 'Posting on the Job board starts at the Filmmaker tier.'; end if;
    insert into public.jobs (title, kind, department, rate, dates, location, remote, description, apply_by)
    values (btrim(d->>'title'), d->>'kind', left(btrim(coalesce(d->>'department', '')), 60), btrim(d->>'rate'), left(btrim(coalesce(d->>'dates', '')), 120),
      left(btrim(coalesce(d->>'location', '')), 100), coalesce((d->>'remote')::boolean, false), btrim(d->>'description'), (d->>'applyBy')::date)
    returning jobs.id into id;
    return id;
  end if;
  select * into j from public.jobs x where x.id = job;
  if j.id is null or (j.created_by is distinct from me and not private.is_super_admin()) then raise exception 'That job isn''t yours to edit.'; end if;
  update public.jobs set title = btrim(d->>'title'), kind = d->>'kind', department = left(btrim(coalesce(d->>'department', '')), 60), rate = btrim(d->>'rate'),
    dates = left(btrim(coalesce(d->>'dates', '')), 120), location = left(btrim(coalesce(d->>'location', '')), 100), remote = coalesce((d->>'remote')::boolean, false),
    description = btrim(d->>'description'), apply_by = (d->>'applyBy')::date,
    status = case when d->>'status' in ('open', 'filled', 'closed') then d->>'status' else status end, updated_at = now()
  where jobs.id = job;
  return job;
end $$;

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  casting_call_id uuid references public.casting_calls (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete cascade,
  applicant_id uuid not null references public.profiles (id) on delete cascade,
  message text not null check (char_length(message) between 10 and 1500),
  -- A reel (YouTube or Vimeo) for a casting call; a portfolio or reel link for a job.
  link text check (link is null or (char_length(link) <= 300 and link ~ '^https://')),
  status text not null default 'submitted' check (status in ('submitted', 'shortlisted', 'declined', 'hired', 'withdrawn')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  constraint one_target check ((casting_call_id is null) <> (job_id is null))
);
create unique index applications_once_per_call on public.applications (casting_call_id, applicant_id) where casting_call_id is not null;
create unique index applications_once_per_job on public.applications (job_id, applicant_id) where job_id is not null;
alter table public.applications enable row level security;

create function private.posted_by_me(call uuid, job uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin()
    or exists (select 1 from public.casting_calls c where c.id = call and c.created_by = auth.uid())
    or exists (select 1 from public.jobs j where j.id = job and j.created_by = auth.uid())
$$;
create policy "applicants and posters see applications" on public.applications for select
  using (applicant_id = auth.uid() or private.posted_by_me(casting_call_id, job_id));

create function public.apply(call uuid, job uuid, message text, link text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); poster uuid; status text; closes date; id uuid; words text := btrim(coalesce(message, '')); url text := nullif(btrim(coalesce(link, '')), '');
begin
  if me is null then raise exception 'Sign in to apply.'; end if;
  if (call is null) = (job is null) then raise exception 'Apply to one casting call or job at a time.'; end if;
  if call is not null then
    if not private.meets_tier('talent') then raise exception 'Applying to casting calls starts at the Talent tier.'; end if;
    select c.created_by, c.status, c.apply_by into poster, status, closes from public.casting_calls c where c.id = call;
    if url is not null and not private.is_reel_link(url) then raise exception 'Add a YouTube or Vimeo link to your reel, or leave it empty.'; end if;
  else
    if private.module_access_for(me, 'jobs') = 'locked' then raise exception 'The Job board isn''t part of your membership.'; end if;
    select j.created_by, case when j.status = 'open' then 'open' else 'closed' end, j.apply_by into poster, status, closes from public.jobs j where j.id = job;
    if url is not null and (url !~ '^https://[^\s/@]+\.[^\s/@]+(/\S*)?$' or char_length(url) > 300) then raise exception 'Add a link that starts with https://, or leave it empty.'; end if;
  end if;
  if status is null then raise exception 'That listing isn''t here.'; end if;
  if poster = me then raise exception 'That''s your own listing.'; end if;
  if status <> 'open' or (closes is not null and closes < current_date) then raise exception 'Applications are closed.'; end if;
  if char_length(words) < 10 then raise exception 'Write a few words about why you''re right for it (10 characters or more).'; end if;
  if char_length(words) > 1500 then raise exception 'Keep your note to 1,500 characters.'; end if;
  if exists (select 1 from public.applications a where a.applicant_id = me and a.casting_call_id is not distinct from call and a.job_id is not distinct from job) then
    raise exception 'You already applied.';
  end if;
  if (select count(*) from public.applications a where a.applicant_id = me and a.created_at > now() - interval '1 day') >= 30 then
    raise exception 'You''ve sent 30 applications today. Try again tomorrow.';
  end if;
  insert into public.applications (casting_call_id, job_id, applicant_id, message, link) values (call, job, me, words, url) returning applications.id into id;
  perform private.notify_link(poster, 'application', me, case when call is not null then '/casting/' || call::text else '/jobs/' || job::text end);
  return id;
end $$;

create function public.set_application_status(application uuid, status text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.applications;
begin
  select * into a from public.applications x where x.id = application;
  if a.id is null then raise exception 'That application isn''t here.'; end if;
  if status = 'withdrawn' then
    if a.applicant_id <> auth.uid() then raise exception 'Only the applicant can withdraw.'; end if;
  else
    if not private.posted_by_me(a.casting_call_id, a.job_id) then raise exception 'Only the person who posted it can answer applications.'; end if;
    if status not in ('submitted', 'shortlisted', 'declined', 'hired') then raise exception 'Choose a status.'; end if;
    if status = 'hired' and a.job_id is null then raise exception 'Casting calls use shortlisted and declined.'; end if;
  end if;
  if a.status = 'withdrawn' then raise exception 'That application was withdrawn.'; end if;
  update public.applications set status = set_application_status.status, updated_at = now() where id = application;
  if status in ('shortlisted', 'declined', 'hired') and status <> a.status then
    perform private.notify_link(a.applicant_id, 'application_update', auth.uid(),
      case when a.casting_call_id is not null then '/casting/' || a.casting_call_id::text else '/jobs/' || a.job_id::text end, status);
  end if;
end $$;

-- 6. Rough Cuts and the Screening room -------------------------------------------------------------------------

create table public.films (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('rough_cut', 'screening')),
  owner_id uuid default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 2 and 100),
  logline text not null check (char_length(logline) between 10 and 300),
  video_url text not null check (char_length(video_url) <= 300),
  runtime_minutes int check (runtime_minutes between 1 and 300),
  credits text not null default '' check (char_length(credits) <= 1500),
  feedback_wanted text not null default '' check (char_length(feedback_wanted) <= 500),
  -- Rough Cuts: all members, Filmmaker tier and up, or only the owner and moderators. The Screening room is members.
  audience text not null default 'members' check (audience in ('members', 'filmmakers', 'team')),
  challenge_id uuid references public.projects (id) on delete set null,
  consent_rights boolean not null check (consent_rights),
  consent_people boolean not null check (consent_people),
  status text not null default 'pending' check (status in ('pending', 'listed', 'declined', 'withdrawn')),
  review_note text check (char_length(review_note) <= 500),
  reviewed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  listed_at timestamptz,
  constraint embeds_only check (video_url ~ '^https://'),
  constraint screening_is_for_members check (kind = 'rough_cut' or audience = 'members')
);
create index films_listed on public.films (kind, listed_at desc) where status = 'listed';
alter table public.films enable row level security;

create function private.can_watch_film(film uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.films f where f.id = film and (
      f.owner_id = auth.uid() or private.can_moderate()
      or (auth.uid() is not null and f.status = 'listed' and not private.is_trashed_profile(f.owner_id)
        and private.module_access_for(auth.uid(), case f.kind when 'rough_cut' then 'rough_cuts' else 'screening' end) <> 'locked'
        and case f.audience when 'members' then true when 'filmmakers' then private.meets_tier('filmmaker') else false end)))
$$;
create policy "watch the films you may see" on public.films for select using (private.can_watch_film(id));

create table public.film_feedback (
  id uuid primary key default gen_random_uuid(),
  film_id uuid not null references public.films (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 2 and 2000),
  at_seconds int check (at_seconds between 0 and 18000),
  created_at timestamptz not null default clock_timestamp(),
  hidden_at timestamptz
);
create index film_feedback_in_order on public.film_feedback (film_id, created_at);
alter table public.film_feedback enable row level security;
create policy "feedback shows with its film" on public.film_feedback for select
  using (private.can_watch_film(film_id) and (hidden_at is null or private.can_moderate()) and not private.is_trashed_profile(author_id));

create table public.film_votes (
  film_id uuid not null references public.films (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (film_id, profile_id)
);
alter table public.film_votes enable row level security;
create policy "see your own votes" on public.film_votes for select using (profile_id = auth.uid());

create table public.film_awards (
  id uuid primary key default gen_random_uuid(),
  film_id uuid not null references public.films (id) on delete cascade,
  title text not null check (char_length(title) between 2 and 60),
  given_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.film_awards enable row level security;
create policy "awards show with their film" on public.film_awards for select using (private.can_watch_film(film_id));

create function public.submit_film(d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); kind text := d->>'kind'; url text := btrim(coalesce(d->>'videoUrl', '')); problems text[] := '{}';
  challenge uuid := private.try_uuid(d->>'challengeId'); id uuid; t int := char_length(btrim(coalesce(d->>'title', ''))); l int := char_length(btrim(coalesce(d->>'logline', '')));
begin
  if me is null then raise exception 'Sign in to share a film.'; end if;
  if kind not in ('rough_cut', 'screening') then raise exception 'Choose Rough Cuts or the Screening room.'; end if;
  if kind = 'rough_cut' and not private.meets_tier('filmmaker') then raise exception 'Sharing Rough Cuts starts at the Filmmaker tier.'; end if;
  if kind = 'screening' and private.module_access_for(me, 'screening') = 'locked' then raise exception 'The Screening room isn''t part of your membership.'; end if;
  if t < 2 or t > 100 then problems := problems || 'Give the film a title (2 to 100 characters).'::text; end if;
  if l < 10 or l > 300 then problems := problems || 'Write a logline of 10 to 300 characters.'::text; end if;
  if not private.is_reel_link(url) then problems := problems || 'Add a YouTube or Vimeo link. Films are shown from those sites, never uploaded here.'::text; end if;
  if d ? 'runtimeMinutes' and d->>'runtimeMinutes' is not null and ((d->>'runtimeMinutes') !~ '^\d{1,3}$' or (d->>'runtimeMinutes')::int not between 1 and 300) then
    problems := problems || 'Runtime is 1 to 300 minutes.'::text;
  end if;
  if coalesce((d->>'consentRights')::boolean, false) is not true then problems := problems || 'Confirm you have the rights to share this film.'::text; end if;
  if coalesce((d->>'consentPeople')::boolean, false) is not true then problems := problems || 'Confirm everyone on screen agreed to be shown to members.'::text; end if;
  if kind = 'screening' and coalesce(d->>'audience', 'members') <> 'members' then problems := problems || 'Screening room films are shown to all members.'::text; end if;
  if coalesce(d->>'audience', 'members') not in ('members', 'filmmakers', 'team') then problems := problems || 'Choose who can watch.'::text; end if;
  if challenge is not null and not exists (select 1 from public.projects p where p.id = challenge and p.kind = 'challenge' and p.status = 'open' and p.trashed_at is null) then
    problems := problems || 'That challenge isn''t open.'::text;
  end if;
  perform private.raise_problems(problems);
  if (select count(*) from public.films f where f.owner_id = me and f.created_at > now() - interval '1 day') >= 5 then
    raise exception 'You''ve shared 5 films today. Try again tomorrow.';
  end if;
  insert into public.films (kind, title, logline, video_url, runtime_minutes, credits, feedback_wanted, audience, challenge_id, consent_rights, consent_people, status, listed_at)
  values (kind, btrim(d->>'title'), btrim(d->>'logline'), url, (d->>'runtimeMinutes')::int, left(btrim(coalesce(d->>'credits', '')), 1500),
    left(btrim(coalesce(d->>'feedbackWanted', '')), 500), coalesce(d->>'audience', 'members'), challenge, true, true,
    case when kind = 'rough_cut' then 'listed' else 'pending' end, case when kind = 'rough_cut' then now() else null end)
  returning films.id into id;
  return id;
end $$;

create function public.review_film(film uuid, decision text, note text) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.films;
begin
  if not private.can_moderate() then raise exception 'Only community moderators review Screening room films.'; end if;
  if decision not in ('listed', 'declined') then raise exception 'Choose list or decline.'; end if;
  select * into f from public.films x where x.id = film;
  if f.id is null or f.status = 'withdrawn' then raise exception 'That film isn''t here.'; end if;
  update public.films set status = decision, review_note = nullif(left(btrim(coalesce(note, '')), 500), ''), reviewed_by = auth.uid(),
    listed_at = case when decision = 'listed' then coalesce(listed_at, now()) else null end
  where id = film;
  perform private.notify_link(f.owner_id, 'film_review', auth.uid(), '/screening/' || film::text, decision);
  perform private.write_audit('content', case when decision = 'listed' then 'Listed a film in the Screening room' else 'Declined a Screening room film' end);
end $$;

create function public.withdraw_film(film uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.films set status = 'withdrawn', listed_at = null where id = film and owner_id = auth.uid() and status <> 'withdrawn';
  if not found then raise exception 'That film isn''t yours to take down.'; end if;
end $$;

create function public.add_film_feedback(film uuid, body text, at_seconds int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); words text := btrim(coalesce(body, '')); owner uuid; id uuid;
begin
  if me is null then raise exception 'Sign in to leave feedback.'; end if;
  if not private.can_watch_film(film) then raise exception 'That film isn''t here.'; end if;
  select f.owner_id into owner from public.films f where f.id = film and f.status = 'listed';
  if not found then raise exception 'Feedback opens once the film is listed.'; end if;
  if char_length(words) < 2 or char_length(words) > 2000 then raise exception 'Feedback is 2 to 2,000 characters.'; end if;
  if at_seconds is not null and (at_seconds < 0 or at_seconds > 18000) then raise exception 'That time code isn''t in the film.'; end if;
  if (select count(*) from public.film_feedback x where x.author_id = me and x.created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'You''re leaving feedback very fast. Wait a few minutes.';
  end if;
  insert into public.film_feedback (film_id, author_id, body, at_seconds) values (film, me, words, at_seconds) returning film_feedback.id into id;
  perform private.notify_link(owner, 'film_feedback', me, (select case f.kind when 'rough_cut' then '/rough-cuts/' else '/screening/' end from public.films f where f.id = film) || film::text);
  return id;
end $$;

create function public.hide_film_feedback(feedback uuid, hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_moderate() then raise exception 'Only community moderators can hide feedback.'; end if;
  update public.film_feedback set hidden_at = case when hidden then now() else null end where id = feedback;
  if not found then raise exception 'That feedback isn''t here.'; end if;
end $$;

create function public.vote_for_film(film uuid, voted boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in to vote.'; end if;
  if not exists (select 1 from public.films f where f.id = film and f.kind = 'screening' and f.status = 'listed') or not private.can_watch_film(film) then
    raise exception 'Voting is for films in the Screening room.';
  end if;
  if exists (select 1 from public.films f where f.id = film and f.owner_id = me) then raise exception 'You can''t vote for your own film.'; end if;
  if voted then insert into public.film_votes (film_id, profile_id) values (film, me) on conflict do nothing;
  else delete from public.film_votes where film_id = film and profile_id = me; end if;
  return (select count(*)::int from public.film_votes v where v.film_id = film);
end $$;

create function public.give_film_award(film uuid, title text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare f public.films; id uuid;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin gives awards.'; end if;
  select * into f from public.films x where x.id = film and x.status = 'listed';
  if f.id is null then raise exception 'Awards go to listed films.'; end if;
  if char_length(btrim(coalesce(title, ''))) not between 2 and 60 then raise exception 'Name the award (2 to 60 characters).'; end if;
  insert into public.film_awards (film_id, title, given_by) values (film, btrim(title), auth.uid()) returning film_awards.id into id;
  perform private.notify_link(f.owner_id, 'film_award', auth.uid(), case f.kind when 'rough_cut' then '/rough-cuts/' else '/screening/' end || film::text);
  perform private.write_audit('content', 'Gave a film award', btrim(title));
  return id;
end $$;

create function public.remove_film_award(award uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin removes awards.'; end if;
  delete from public.film_awards where id = award;
  if not found then raise exception 'That award isn''t here.'; end if;
end $$;

-- Vote counts for films the reader can watch (counts only, never who voted).
create function public.film_vote_counts(films uuid[]) returns table (film_id uuid, votes int, mine boolean)
language sql stable security definer set search_path = '' as $$
  select f.id, (select count(*)::int from public.film_votes v where v.film_id = f.id),
    exists (select 1 from public.film_votes v where v.film_id = f.id and v.profile_id = auth.uid())
  from public.films f where f.id = any (films) and private.can_watch_film(f.id)
$$;

-- 7. Deleting an account removes what that person wrote here; their casting calls and jobs close ------------------

create function private.forget_community_two() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    delete from public.lounge_messages where author_id = new.id;
    delete from public.direct_messages where sender_id = new.id;
    delete from public.film_feedback where author_id = new.id;
    delete from public.films where owner_id = new.id;
    delete from public.applications where applicant_id = new.id;
    delete from public.project_requests where requester_id = new.id;
    delete from public.project_members where profile_id = new.id;
    delete from public.member_blocks where blocker_id = new.id or blocked_id = new.id;
    update public.casting_calls set status = 'closed' where created_by = new.id;
    update public.jobs set status = 'closed' where created_by = new.id;
  end if;
  return new;
end $$;
create trigger forget_community_two after update of deleted_at on public.profiles for each row execute function private.forget_community_two();

-- 8. Grants: read through the rules above; every write goes through the functions ----------------------------

revoke all on public.member_blocks, public.conversations, public.conversation_members, public.direct_messages, public.lounge_messages,
  public.message_reports, public.project_members, public.project_requests, public.casting_calls, public.jobs, public.applications,
  public.films, public.film_feedback, public.film_votes, public.film_awards
  from anon, authenticated, service_role;
grant select on public.member_blocks, public.conversations, public.conversation_members, public.direct_messages, public.lounge_messages,
  public.message_reports, public.project_members, public.project_requests, public.casting_calls, public.jobs, public.applications,
  public.films, public.film_feedback, public.film_votes, public.film_awards
  to authenticated;
grant all on public.member_blocks, public.conversations, public.conversation_members, public.direct_messages, public.lounge_messages,
  public.message_reports, public.project_members, public.project_requests, public.casting_calls, public.jobs, public.applications,
  public.films, public.film_feedback, public.film_votes, public.film_awards
  to service_role;

-- Used inside reading rules, so every role may call them.
grant execute on function private.is_active_member(uuid), private.blocked_between(uuid, uuid), private.in_conversation(uuid),
  private.can_message(uuid, uuid), private.owns_project(uuid), private.posted_by_me(uuid, uuid), private.can_watch_film(uuid)
  to anon, authenticated, service_role;
revoke execute on function private.notify_link(uuid, text, uuid, text, text), private.forget_community_two(), private.posting_problems(text, jsonb)
  from public, anon, authenticated;

revoke execute on function public.can_message_member(uuid), public.send_direct_message(uuid, text), public.mark_conversation_read(uuid),
  public.archive_conversation(uuid, boolean), public.my_conversations(boolean), public.block_member(uuid, boolean), public.post_lounge_message(text),
  public.hide_lounge_message(uuid, boolean), public.report_message(uuid, uuid, text, text), public.chat_report_queue(),
  public.resolve_chat_report(uuid, uuid, text), public.request_to_join(uuid, text, text), public.answer_join_request(uuid, boolean),
  public.withdraw_join_request(uuid), public.leave_project(uuid, uuid), public.save_casting_call(uuid, jsonb), public.save_job(uuid, jsonb),
  public.apply(uuid, uuid, text, text), public.set_application_status(uuid, text), public.submit_film(jsonb), public.review_film(uuid, text, text),
  public.withdraw_film(uuid), public.add_film_feedback(uuid, text, int), public.hide_film_feedback(uuid, boolean), public.vote_for_film(uuid, boolean),
  public.give_film_award(uuid, text), public.remove_film_award(uuid), public.film_vote_counts(uuid[])
  from public, anon;
grant execute on function public.can_message_member(uuid), public.send_direct_message(uuid, text), public.mark_conversation_read(uuid),
  public.archive_conversation(uuid, boolean), public.my_conversations(boolean), public.block_member(uuid, boolean), public.post_lounge_message(text),
  public.hide_lounge_message(uuid, boolean), public.report_message(uuid, uuid, text, text), public.chat_report_queue(),
  public.resolve_chat_report(uuid, uuid, text), public.request_to_join(uuid, text, text), public.answer_join_request(uuid, boolean),
  public.withdraw_join_request(uuid), public.leave_project(uuid, uuid), public.save_casting_call(uuid, jsonb), public.save_job(uuid, jsonb),
  public.apply(uuid, uuid, text, text), public.set_application_status(uuid, text), public.submit_film(jsonb), public.review_film(uuid, text, text),
  public.withdraw_film(uuid), public.add_film_feedback(uuid, text, int), public.hide_film_feedback(uuid, boolean), public.vote_for_film(uuid, boolean),
  public.give_film_award(uuid, text), public.remove_film_award(uuid), public.film_vote_counts(uuid[])
  to authenticated;
