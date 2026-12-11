-- Undo 20261117520000_newsletter_on_by_default.sql: the newsletter goes back to opt-in (file 53's rules). Members who
-- turned it on themselves keep it; everyone else is switched off, and new members start off. Run before undoing file 53.
alter table public.account_settings alter column newsletter_opt_in set default false;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'account_settings' and column_name = 'newsletter_chosen_at') then
    execute 'update public.account_settings set newsletter_opt_in = false where newsletter_opt_in and newsletter_chosen_at is null';
  end if;
end $$;

-- File 53's audience and member functions.
-- Who gets the newsletter: real, active members who said yes. Never AI accounts or demo people.
create or replace function private.newsletter_audience() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p join public.account_settings s on s.profile_id = p.id
  where s.newsletter_opt_in and p.deleted_at is null and p.trashed_at is null and not p.is_ai and not p.is_demo
$$;
-- Members' side: the Settings tick.
create or replace function public.set_newsletter_opt_in(opt_in boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in to change your newsletter setting.'; end if;
  insert into public.account_settings (profile_id, newsletter_opt_in) values (me, coalesce(opt_in, false))
    on conflict (profile_id) do update set newsletter_opt_in = excluded.newsletter_opt_in;
  -- Saying no also stops copies that are still waiting to go.
  if not coalesce(opt_in, false) then
    update public.newsletter_deliveries set status = 'skipped' where profile_id = me and status = 'queued' and not is_test;
  end if;
  return coalesce(opt_in, false);
end $$;

create or replace function public.my_newsletter_opt_in() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('optIn', coalesce((select s.newsletter_opt_in from public.account_settings s where s.profile_id = auth.uid()), false),
    'available', private.service_module_on('newsletter'))
$$;

-- One-click unsubscribe: anyone holding the link may only turn that member's newsletter off.
create or replace function public.unsubscribe_newsletter(token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  select u.profile_id into who from public.newsletter_unsubscribes u where u.token_hash = sha256(convert_to(coalesce(token, ''), 'UTF8'));
  if who is null then return false; end if;
  update public.account_settings set newsletter_opt_in = false where profile_id = who;
  update public.newsletter_deliveries set status = 'skipped' where profile_id = who and status = 'queued' and not is_test;
  return true;
end $$;

do $$
declare def text;
begin
  select pg_get_functiondef('public.send_newsletter(uuid)'::regprocedure) into def;
  if position('Every member has turned the newsletter off' in def) > 0 then
    execute replace(def, 'Every member has turned the newsletter off, so there is no one to send it to.',
      'Nobody has signed up for the newsletter yet, so there is no one to send it to.');
  end if;
end $$;

alter table public.account_settings drop column if exists newsletter_chosen_at;
alter table public.service_settings drop column if exists newsletter_default_on_at;
