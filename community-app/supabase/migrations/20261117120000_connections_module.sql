-- Connections (Joey's build queue, 2026-11-16). Members ask to connect; the other person accepts or declines.
--   * Only the two people in a request or connection can see it (row-level security). Everything else goes through
--     the functions below.
--   * Asking someone who already asked you connects you both. Asking twice changes nothing.
--   * Demo Content people accept at once, so the site feels alive; their connections go with them when the Super Admin
--     removes demo content (their accounts are deleted, and connections are deleted with the account).
--   * Notices: the other person hears about a request; the person who asked hears when it is accepted.
--   * A switchable module (Admin, Modules), on to start. Off: nothing shows and no one can send requests; nothing is
--     deleted.
-- Nothing here uses a paid service.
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

create function private.connections_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.community_modules m where m.id = 'connections'), false)
$$;

-- Whether a connection between a and b may show: both accounts still here (not deleted or in the trash), demo people
-- only while Demo Content is on, and neither has blocked the other.
create function private.connection_shows(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.profiles p where p.id in (a, b)
      and (p.deleted_at is not null or p.trashed_at is not null or (p.is_demo and not private.demo_on())))
    and not private.blocked_between(a, b)
$$;

create table public.connections (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  -- One row per pair, whichever way round they asked.
  pair_key text generated always as (least(requester_id::text, addressee_id::text) || ':' || greatest(requester_id::text, addressee_id::text)) stored,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> addressee_id),
  unique (pair_key)
);
create index connections_received on public.connections (addressee_id, status);
create index connections_sent on public.connections (requester_id, status);
alter table public.connections enable row level security;
create policy "only the two people in a connection see it" on public.connections for select
  using (private.connections_on() and auth.uid() in (requester_id, addressee_id) and private.connection_shows(requester_id, addressee_id));
grant select on public.connections to authenticated;
grant select, insert, update, delete on public.connections to service_role;

-- Ask to connect. Returns where things stand: 'sent', or 'connected' (they had asked you first, or it's a demo person).
create function public.send_connection_request(member uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  target public.profiles;
  existing public.connections;
  key text;
  n int;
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

  select * into existing from public.connections c where c.pair_key = key for update;
  if found then
    if existing.status = 'accepted' then return 'connected'; end if;
    if existing.requester_id = me then return 'sent'; end if;
    -- They asked you first: asking back accepts.
    update public.connections set status = 'accepted', responded_at = now() where id = existing.id;
    perform private.notify_link(existing.requester_id, 'connection_accepted', me, '/connections');
    return 'connected';
  end if;

  select count(*) into n from public.connections c where c.requester_id = me and c.status = 'pending';
  if n >= 100 then raise exception 'You have 100 requests waiting. Withdraw some under Connections, Sent, before you send more.'; end if;
  select count(*) into n from public.connections c where c.requester_id = me and c.created_at > now() - interval '1 day';
  if n >= 50 then raise exception 'That''s a lot of requests for one day. Try again tomorrow.'; end if;

  if target.is_demo then
    insert into public.connections (requester_id, addressee_id, status, responded_at) values (me, member, 'accepted', now())
      on conflict (pair_key) do nothing;
    perform private.notify_link(me, 'connection_accepted', member, '/connections');
    return 'connected';
  end if;
  insert into public.connections (requester_id, addressee_id) values (me, member) on conflict (pair_key) do nothing;
  if not found then
    -- Both asked at the same moment: go again, now that the other row is there.
    return public.send_connection_request(member);
  end if;
  perform private.notify_link(member, 'connection_request', me, '/connections/received');
  return 'sent';
end $$;

-- Accept or decline a request someone sent you. Declining quietly removes it; they can ask again later.
create function public.answer_connection_request(request uuid, accept boolean) returns text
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
  delete from public.connections where id = r.id;
  -- The request's notice has nothing left to answer.
  delete from public.notifications n where n.profile_id = me and n.kind = 'connection_request' and n.actor_id = r.requester_id;
  return 'none';
end $$;

-- Remove a connection, or withdraw a request you sent. Requests sent to you are declined instead. Returns whether
-- anything was removed.
create function public.remove_connection(member uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); gone uuid; was_pending boolean;
begin
  if me is null then raise exception 'Sign in to manage your connections.'; end if;
  delete from public.connections c
    where c.pair_key = least(me::text, member::text) || ':' || greatest(me::text, member::text)
      and (c.status = 'accepted' or c.requester_id = me)
    returning c.id, c.status = 'pending' into gone, was_pending;
  -- A withdrawn request takes its notice with it.
  if was_pending then
    delete from public.notifications n where n.profile_id = member and n.kind = 'connection_request' and n.actor_id = me;
  end if;
  return gone is not null;
end $$;

-- Your connections, the requests waiting for you, and the ones you sent, with each person's card.
create function public.my_connections() returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select c.id, c.status, c.created_at, c.responded_at, c.requester_id = auth.uid() as sent,
      case when c.requester_id = auth.uid() then c.addressee_id else c.requester_id end as other
    from public.connections c
    where private.connections_on() and auth.uid() in (c.requester_id, c.addressee_id) and private.connection_shows(c.requester_id, c.addressee_id)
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
      from cards where status = 'pending' and sent), '[]'::jsonb)
  )
$$;

revoke execute on function public.send_connection_request(uuid), public.answer_connection_request(uuid, boolean), public.remove_connection(uuid),
  public.my_connections() from public, anon;
grant execute on function public.send_connection_request(uuid), public.answer_connection_request(uuid, boolean), public.remove_connection(uuid),
  public.my_connections() to authenticated;
