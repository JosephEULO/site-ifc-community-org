-- Connections (Joey's build queue, 2026-11-16). Members ask to connect; the other person accepts or declines.
--   * Only the two people in a request or connection can see it (row-level security). Everything else goes through
--     the functions below.
--   * Asking someone who already asked you connects you both. Asking twice changes nothing.
--   * Declining is quiet: the person who asked still sees their request as waiting. Declined and withdrawn requests stay
--     on record, so asking again within 30 days sends no new notice, and the daily cap counts every request sent.
--   * Demo Content people accept at once, so the site feels alive; their connections go with them when the Super Admin
--     removes demo content (their accounts are deleted, and connections are deleted with the account).
--   * Notices: the other person hears about a request; the person who asked hears when it is accepted. Connection
--     notices hide while the module is off, and notices from demo people go with them.
--   * A switchable module (Admin, Modules), on to start. Off: nothing shows and no one can send requests; nothing is
--     deleted.
-- Nothing here uses a paid service. Safe to run more than once.
-- Rollback: supabase/rollbacks/20261117120000_connections_module.down.sql

insert into public.community_modules (id, enabled) values ('connections', true) on conflict (id) do nothing;

-- Two new kinds of notice. Rebuilt from the kinds already allowed, so it keeps whatever other modules have added.
do $$
declare kinds text[]; def text;
begin
  select pg_get_constraintdef(c.oid) into def from pg_constraint c where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass;
  -- The check reads either IN ('a', 'b') or = ANY ('{a,b}'::text[]), depending on who last wrote it.
  select array_agg(distinct k order by k) into kinds from (
    select (regexp_matches(coalesce(def, ''), '''([a-z_]+)''::text', 'g'))[1] k
    union select btrim(unnest(string_to_array((regexp_match(coalesce(def, ''), '''\{([^}]*)\}'''))[1], ',')))
    union select 'connection_request'
    union select 'connection_accepted'
  ) x where k ~ '^[a-z_]+$';
  alter table public.notifications drop constraint if exists notifications_kind_check;
  execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', kinds);
end $$;

create or replace function private.connections_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.community_modules m where m.id = 'connections'), false)
$$;

-- Whether a connection between a and b may show: both accounts still here (not deleted or in the trash), demo people
-- only while Demo Content is on, and neither has blocked the other.
create or replace function private.connection_shows(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.profiles p where p.id in (a, b)
      and (p.deleted_at is not null or p.trashed_at is not null or (p.is_demo and not private.demo_on())))
    and not private.blocked_between(a, b)
$$;

create table if not exists public.connections (
  id uuid primary key default gen_random_uuid(),
  -- Who asked most recently, and who was asked.
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  -- One row per pair, whichever way round they asked.
  pair_key text generated always as (least(requester_id::text, addressee_id::text) || ':' || greatest(requester_id::text, addressee_id::text)) stored,
  -- 'declined' shows to the person who asked as still waiting; 'withdrawn' shows to no one. Both stay on record.
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  declined_at timestamptz,
  -- When the person asked last got a notice about a request from the person asking.
  last_notice_at timestamptz,
  check (requester_id <> addressee_id),
  unique (pair_key)
);
create index if not exists connections_received on public.connections (addressee_id, status);
create index if not exists connections_sent on public.connections (requester_id, status);
alter table public.connections enable row level security;
drop policy if exists "only the two people in a connection see it" on public.connections;
create policy "only the two people in a connection see it" on public.connections for select
  using (private.connections_on() and private.connection_shows(requester_id, addressee_id) and (
    (status in ('pending', 'accepted') and auth.uid() in (requester_id, addressee_id))
    -- A decline is quiet: only the person who asked still sees the request, as waiting.
    or (status = 'declined' and auth.uid() = requester_id)));
grant select on public.connections to authenticated;
grant select, insert, update, delete on public.connections to service_role;

-- Every request sent, kept for the limits (50 a day, 3 to the same person in 30 days). Only the functions read it.
create table if not exists public.connection_sends (
  id bigint generated always as identity primary key,
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists connection_sends_recent on public.connection_sends (requester_id, created_at desc);
alter table public.connection_sends enable row level security;
grant select, insert, update, delete on public.connection_sends to service_role;

-- Connection notices hide while the module is off, and notices from demo people hide while Demo Content is off.
create or replace function private.connection_notice_shows(what text, actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select what not in ('connection_request', 'connection_accepted')
    or (private.connections_on() and not exists (select 1 from public.profiles p where p.id = actor and p.is_demo and not private.demo_on()))
$$;
drop policy if exists "connection notices follow the module" on public.notifications;
create policy "connection notices follow the module" on public.notifications as restrictive for select
  using (private.connection_notice_shows(kind, actor_id));

-- Removing demo people takes the notices they caused with them (an empty "Someone" otherwise). A trigger, so it works
-- whichever version of remove_demo_content() runs.
create or replace function private.forget_demo_notices() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notifications where actor_id = old.id;
  return old;
end $$;
drop trigger if exists forget_demo_notices on public.profiles;
create trigger forget_demo_notices before delete on public.profiles for each row when (old.is_demo) execute function private.forget_demo_notices();

-- Ask to connect. Returns where things stand: 'sent', or 'connected' (they had asked you first, or it's a demo person).
create or replace function public.send_connection_request(member uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  target public.profiles;
  r public.connections;
  key text;
  n int;
  quiet boolean;
begin
  if me is null or not private.is_active_member(me) then raise exception 'Sign in to connect with members.'; end if;
  if not private.connections_on() then raise exception 'Connections are switched off right now.'; end if;
  if member is null or member = me then raise exception 'You can''t connect with yourself.'; end if;
  select * into target from public.profiles p where p.id = member;
  if not found or target.deleted_at is not null or target.trashed_at is not null or (target.is_demo and not private.demo_on()) then
    raise exception 'That member isn''t here.';
  end if;
  if target.is_ai and not target.is_demo then raise exception 'Guides don''t take connection requests.'; end if;
  if private.blocked_between(me, member) then raise exception 'You can''t connect with this member.'; end if;
  key := least(me::text, member::text) || ':' || greatest(me::text, member::text);

  select * into r from public.connections c where c.pair_key = key for update;
  if found then
    if r.status = 'accepted' then return 'connected'; end if;
    if r.status = 'pending' and r.requester_id = me then return 'sent'; end if;
    if r.status = 'pending' then
      -- They asked you first: asking back accepts.
      update public.connections set status = 'accepted', responded_at = now() where id = r.id;
      perform private.notify_link(r.requester_id, 'connection_accepted', me, '/connections');
      return 'connected';
    end if;
    -- Declined you less than 30 days ago: it still shows to you as waiting; nothing is sent.
    if r.requester_id = me and r.declined_at > now() - interval '30 days' then
      update public.connections set status = 'declined' where id = r.id and status <> 'declined';
      return 'sent';
    end if;
  end if;

  select count(*) into n from public.connections c where c.requester_id = me and c.status in ('pending', 'declined');
  if n >= 100 then raise exception 'You have 100 requests waiting. Withdraw some under Connections, Sent, before you send more.'; end if;
  select count(*) into n from public.connection_sends s where s.requester_id = me and s.created_at > now() - interval '1 day';
  if n >= 50 then raise exception 'That''s a lot of requests for one day. Try again tomorrow.'; end if;
  select count(*) into n from public.connection_sends s where s.requester_id = me and s.addressee_id = member and s.created_at > now() - interval '30 days';
  if n >= 3 then raise exception 'You''ve asked % a few times lately. Try again in a few weeks.', target.display_name; end if;
  insert into public.connection_sends (requester_id, addressee_id) values (me, member);

  if target.is_demo then
    insert into public.connections (requester_id, addressee_id, status, responded_at) values (me, member, 'accepted', now())
      on conflict (pair_key) do update set requester_id = excluded.requester_id, addressee_id = excluded.addressee_id,
        status = 'accepted', responded_at = now(), declined_at = null;
    perform private.notify_link(me, 'connection_accepted', member, '/connections');
    return 'connected';
  end if;

  -- One notice per person asking, per 30 days: a request withdrawn and sent again stays quiet.
  quiet := coalesce(r.id is not null and r.requester_id = me and r.last_notice_at > now() - interval '30 days', false);
  if r.id is not null then
    update public.connections set requester_id = me, addressee_id = member, status = 'pending', created_at = now(), responded_at = null,
      declined_at = null, last_notice_at = case when quiet then r.last_notice_at else now() end
      where id = r.id;
  else
    insert into public.connections (requester_id, addressee_id, last_notice_at) values (me, member, now()) on conflict (pair_key) do nothing;
    if not found then
      -- Both asked at the same moment: go again, now that the other row is there.
      return public.send_connection_request(member);
    end if;
  end if;
  if not quiet then perform private.notify_link(member, 'connection_request', me, '/connections/received'); end if;
  return 'sent';
end $$;

-- Accept or decline a request someone sent you. Declining is quiet: they still see it as waiting.
create or replace function public.answer_connection_request(request uuid, accept boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.connections;
begin
  if me is null or not private.is_active_member(me) then raise exception 'Sign in to answer requests.'; end if;
  if not private.connections_on() then raise exception 'Connections are switched off right now.'; end if;
  select * into r from public.connections c where c.id = request and c.addressee_id = me and c.status = 'pending' for update;
  if not found or not private.connection_shows(r.requester_id, r.addressee_id) then raise exception 'That request isn''t waiting any more.'; end if;
  if coalesce(accept, false) then
    update public.connections set status = 'accepted', responded_at = now() where id = r.id;
    perform private.notify_link(r.requester_id, 'connection_accepted', me, '/connections');
    return 'connected';
  end if;
  update public.connections set status = 'declined', responded_at = now(), declined_at = now() where id = r.id;
  -- The request's notice has nothing left to answer.
  delete from public.notifications n where n.profile_id = me and n.kind = 'connection_request' and n.actor_id = r.requester_id;
  return 'none';
end $$;

-- Remove a connection, or withdraw a request you sent. Requests sent to you are declined instead. Returns whether
-- anything changed.
create or replace function public.remove_connection(member uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.connections;
begin
  if me is null then raise exception 'Sign in to manage your connections.'; end if;
  select * into r from public.connections c where c.pair_key = least(me::text, member::text) || ':' || greatest(me::text, member::text) for update;
  if not found then return false; end if;
  if r.status = 'accepted' then
    delete from public.connections where id = r.id;
    return true;
  end if;
  if r.requester_id = me and r.status in ('pending', 'declined') then
    -- Kept on record (with any decline), so asking again soon sends no new notice.
    update public.connections set status = 'withdrawn', responded_at = now() where id = r.id;
    delete from public.notifications n where n.profile_id = member and n.kind = 'connection_request' and n.actor_id = me;
    return true;
  end if;
  return false;
end $$;

-- Your connections, the requests waiting for you, and the ones you sent, with each person's card. A request that was
-- declined still shows under Sent.
create or replace function public.my_connections() returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select c.id, c.status, c.created_at, c.responded_at, c.requester_id = auth.uid() as sent,
      case when c.requester_id = auth.uid() then c.addressee_id else c.requester_id end as other
    from public.connections c
    where private.connections_on() and auth.uid() in (c.requester_id, c.addressee_id) and private.connection_shows(c.requester_id, c.addressee_id)
      and (c.status in ('pending', 'accepted') or (c.status = 'declined' and c.requester_id = auth.uid()))
  ), cards as (
    select m.*, jsonb_build_object(
      'id', p.id, 'handle', p.handle::text, 'displayName', p.display_name, 'avatar', p.avatar, 'location', p.location, 'isDemo', p.is_demo,
      'roles', coalesce((select jsonb_agg(r.role_id order by r.rank) from public.profile_roles r where r.profile_id = p.id), '[]'::jsonb)
    ) as member
    from mine m join public.profiles p on p.id = m.other
  )
  select jsonb_build_object(
    'connections', coalesce((select jsonb_agg(jsonb_build_object('requestId', id, 'member', member, 'at', coalesce(responded_at, created_at))
      order by coalesce(responded_at, created_at) desc) from cards where status = 'accepted'), '[]'::jsonb),
    'received', coalesce((select jsonb_agg(jsonb_build_object('requestId', id, 'member', member, 'at', created_at) order by created_at desc)
      from cards where status = 'pending' and not sent), '[]'::jsonb),
    'sent', coalesce((select jsonb_agg(jsonb_build_object('requestId', id, 'member', member, 'at', created_at) order by created_at desc)
      from cards where status in ('pending', 'declined') and sent), '[]'::jsonb)
  )
$$;

-- Connected members can message each other even if they share no Space (Joey, 2026-11-16). Only "People in my
-- Spaces" changes, to "People in my Spaces and my connections"; "Nobody", blocks, guides, deleted accounts and the
-- Messages switch (checked in can_message_member and send_direct_message) work as before.
create or replace function private.can_message(actor uuid, target uuid) returns boolean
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
      or (private.connections_on() and exists (
        select 1 from public.connections k
        where k.pair_key = least(actor::text, target::text) || ':' || greatest(actor::text, target::text) and k.status = 'accepted'))
    end
  end
$$;

revoke execute on function public.send_connection_request(uuid), public.answer_connection_request(uuid, boolean), public.remove_connection(uuid),
  public.my_connections() from public, anon;
grant execute on function public.send_connection_request(uuid), public.answer_connection_request(uuid, boolean), public.remove_connection(uuid),
  public.my_connections() to authenticated;
revoke execute on function private.forget_demo_notices() from public, anon, authenticated;
