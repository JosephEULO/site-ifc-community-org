-- Undo 20261117120000_connections_module.sql. This removes the module and every connection and request in it, so only
-- run it if you mean to.
-- can_message as it was before (20261113130000_community_features_two.sql), without connections. First, so it no
-- longer reads the connections table.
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
    end
  end
$$;
drop function if exists public.my_connections();
drop function if exists public.remove_connection(uuid);
drop function if exists public.answer_connection_request(uuid, boolean);
drop function if exists public.send_connection_request(uuid);
drop table if exists public.connection_sends;
drop table if exists public.connections;
drop trigger if exists forget_demo_notices on public.profiles;
drop function if exists private.forget_demo_notices();
drop policy if exists "connection notices follow the module" on public.notifications;
drop function if exists private.connection_notice_shows(text, uuid);
drop function if exists private.connection_shows(uuid, uuid);
drop function if exists private.connections_on();
delete from public.notifications where kind in ('connection_request', 'connection_accepted');
-- Rebuild the list of notice kinds without the two this module added, keeping everything else.
do $$
declare kinds text[]; def text;
begin
  select pg_get_constraintdef(c.oid) into def from pg_constraint c where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass;
  select array_agg(distinct k order by k) into kinds from (
    select (regexp_matches(coalesce(def, ''), '''([a-z_]+)''::text', 'g'))[1] k
    union select btrim(unnest(string_to_array((regexp_match(coalesce(def, ''), '''\{([^}]*)\}'''))[1], ',')))
  ) x where k ~ '^[a-z_]+$' and k not in ('connection_request', 'connection_accepted');
  alter table public.notifications drop constraint if exists notifications_kind_check;
  execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', kinds);
end $$;
delete from public.community_modules where id = 'connections';
