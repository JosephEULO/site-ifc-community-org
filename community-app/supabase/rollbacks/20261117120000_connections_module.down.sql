-- Undo 20261117120000_connections_module.sql. This removes the module and every connection and request in it, so only
-- run it if you mean to.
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
