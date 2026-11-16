-- The newsletter is on by default (Joey 2026-11-16: "No, on by default"). File 55. Safe to run more than once.
-- Needs file 53 (newsletter_module) first. Rollback: supabase/rollbacks/20261117520000_newsletter_on_by_default.down.sql
--
-- 1. New members start subscribed (account_settings.newsletter_opt_in now defaults to on).
-- 2. Existing members are switched on once, except anyone who turned it off themselves. From now on, a member's own
--    choice (the Settings switch or the unsubscribe link in an email) is recorded in newsletter_chosen_at, and the
--    one-time switch-on is recorded in service_settings, so running this file again never undoes a member's choice.
-- 3. AI accounts and demo people are never subscribed: their switch is set off, and the audience leaves them out.
-- 4. Every email still carries the one-click unsubscribe link, and the switch stays in Settings, Newsletter.
--
-- Running file 53 again after this file puts back 53's opt-in functions; run this file again after it.

alter table public.account_settings alter column newsletter_opt_in set default true;
-- When the member set the newsletter themselves (Settings switch or the unsubscribe link). Empty until they do.
alter table public.account_settings add column if not exists newsletter_chosen_at timestamptz;
-- When this file switched existing members on (once).
alter table public.service_settings add column if not exists newsletter_default_on_at timestamptz;

-- 2. The one-time switch-on.
do $$
begin
  if exists (select 1 from public.service_settings where id and newsletter_default_on_at is null) then
    update public.account_settings s set newsletter_opt_in = true
      from public.profiles p
      where p.id = s.profile_id and not s.newsletter_opt_in and s.newsletter_chosen_at is null
        and p.deleted_at is null and p.trashed_at is null and not p.is_ai and not p.is_demo;
    update public.service_settings set newsletter_default_on_at = now() where id;
  end if;
end $$;

-- 3. AI accounts and demo people: always off (every run).
update public.account_settings s set newsletter_opt_in = false
  from public.profiles p
  where p.id = s.profile_id and s.newsletter_opt_in and (p.is_ai or p.is_demo);

-- Who gets the newsletter: real, active members who haven't turned it off. A member with no settings row yet counts
-- as on. Never AI accounts or demo people.
create or replace function private.newsletter_audience() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p left join public.account_settings s on s.profile_id = p.id
  where coalesce(s.newsletter_opt_in, true) and p.deleted_at is null and p.trashed_at is null and not p.is_ai and not p.is_demo
$$;

-- Members' side: the Settings switch. Records that the member chose.
create or replace function public.set_newsletter_opt_in(opt_in boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); want boolean := coalesce(opt_in, false);
begin
  if me is null then raise exception 'Sign in to change your newsletter setting.'; end if;
  insert into public.account_settings (profile_id, newsletter_opt_in, newsletter_chosen_at) values (me, want, now())
    on conflict (profile_id) do update set newsletter_opt_in = excluded.newsletter_opt_in, newsletter_chosen_at = now();
  -- Saying no also stops copies that are still waiting to go.
  if not want then
    update public.newsletter_deliveries set status = 'skipped' where profile_id = me and status = 'queued' and not is_test;
  end if;
  return want;
end $$;

-- What the Settings switch shows. AI accounts and demo people always see it off, because they never get it.
create or replace function public.my_newsletter_opt_in() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'optIn', coalesce((select coalesce(s.newsletter_opt_in, true) and not p.is_ai and not p.is_demo
                       from public.profiles p left join public.account_settings s on s.profile_id = p.id
                       where p.id = auth.uid()), false),
    'available', private.service_module_on('newsletter'))
$$;

-- One-click unsubscribe: anyone holding the link may only turn that member's newsletter off. Works for a member with
-- no settings row too, and records the choice so nothing switches them back on.
create or replace function public.unsubscribe_newsletter(token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  select u.profile_id into who from public.newsletter_unsubscribes u where u.token_hash = sha256(convert_to(coalesce(token, ''), 'UTF8'));
  if who is null then return false; end if;
  insert into public.account_settings (profile_id, newsletter_opt_in, newsletter_chosen_at) values (who, false, now())
    on conflict (profile_id) do update set newsletter_opt_in = false, newsletter_chosen_at = now();
  update public.newsletter_deliveries set status = 'skipped' where profile_id = who and status = 'queued' and not is_test;
  return true;
end $$;

-- Sending with nobody left to send to now means everyone turned it off (file 53's words said nobody had signed up).
do $$
declare def text;
begin
  select pg_get_functiondef('public.send_newsletter(uuid)'::regprocedure) into def;
  if position('Nobody has signed up for the newsletter yet' in def) > 0 then
    execute replace(def, 'Nobody has signed up for the newsletter yet, so there is no one to send it to.',
      'Every member has turned the newsletter off, so there is no one to send it to.');
  end if;
end $$;

revoke execute on function private.newsletter_audience() from public, anon, authenticated;
revoke execute on function public.set_newsletter_opt_in(boolean), public.my_newsletter_opt_in(), public.unsubscribe_newsletter(text) from public;
grant execute on function public.set_newsletter_opt_in(boolean), public.my_newsletter_opt_in() to authenticated;
revoke execute on function public.set_newsletter_opt_in(boolean), public.my_newsletter_opt_in() from anon;
grant execute on function public.unsubscribe_newsletter(text) to anon, authenticated;
