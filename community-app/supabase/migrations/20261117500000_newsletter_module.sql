-- Newsletter module (Brevo), the services' settings row and the Brevo and OneSignal key rules (Services builder,
-- Joey 2026-11-16: "Let's do all 9"). File 53. Safe to run more than once.
-- Needs file 50 (20261117300000_service_modules.sql) first. Rollback: supabase/rollbacks/20261117500000_newsletter_module.down.sql
--
-- 1. Brevo and OneSignal join the built-in API keys. The key rules are added in place to private.api_key_rule, so
--    rows other files added (Turnstile, PostHog, Realtime, file 50) are kept, and the allowed services are read from
--    the current check and extended.
-- 2. public.service_settings: one row for the outside services. The UptimeRobot status page address (Admin, Health)
--    and the newsletter's daily cap (280, under Brevo's free 300 a day).
-- 3. Two switches, 'newsletter' and 'push_notifications', off until the Super Admin turns them on, and refused while
--    their keys aren't saved in Admin, API keys (file 50's guard, extended here). Needs file 50 first.
-- 4. Members opt in to the newsletter in Settings (account_settings.newsletter_opt_in, off by default: only people who
--    said yes get it). The Super Admin writes an issue in Admin, Newsletter and sends it; the send-newsletter
--    function (run by the scheduler) sends at most the daily cap each day through Brevo and carries on the next day.
--    Every email carries a one-click unsubscribe link that only turns the newsletter off.

-- 1. Keys ----------------------------------------------------------------------------------------------------------------

do $$
declare def text; cname text; svc text[]; allowed text; at integer; head text;
begin
  select pg_get_functiondef('private.api_key_rule(text)'::regprocedure) into def;
  if position('BREVO_API_KEY' in def) = 0 then
    -- Add the rows just before the end of the values list, whatever rows are already there.
    at := position(') as r (name, service, pattern, problem)' in def);
    if at = 0 then raise exception 'private.api_key_rule has changed; add the Brevo and OneSignal rows by hand.'; end if;
    head := rtrim(left(def, at - 1), ' ' || chr(9) || chr(10) || chr(13));
    if right(head, 1) <> ')' then raise exception 'private.api_key_rule has changed; add the Brevo and OneSignal rows by hand.'; end if;
    def := head || ',' || chr(10)
      || $r$    ('BREVO_API_KEY', 'brevo', '^xkeysib-[A-Za-z0-9-]{20,200}$', 'A Brevo API key starts with xkeysib-.'),$r$ || chr(10)
      || $r$    ('BREVO_SENDER_EMAIL', 'brevo', '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$', 'The sender is one email address, added and confirmed in Brevo, Senders.'),$r$ || chr(10)
      || $r$    ('BREVO_SENDER_NAME', 'brevo', '^[^<>@[:cntrl:]]{1,70}$', 'The sender name is up to 70 characters, without < > or @.'),$r$ || chr(10)
      || $r$    ('ONESIGNAL_APP_ID', 'onesignal', '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', 'The OneSignal App ID looks like 8a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d (Settings, Keys & IDs).'),$r$ || chr(10)
      || $r$    ('ONESIGNAL_API_KEY', 'onesignal', '^os_v2_app_[A-Za-z0-9]{20,255}$', 'A OneSignal App API key starts with os_v2_app_ (Settings, Keys & IDs, Add Key).')$r$ || chr(10)
      || '  ' || substr(def, at);
    execute def;
  end if;

  -- Allow the two new services wherever keys and connection checks name a service.
  foreach cname in array array['api_keys_service_check', 'integration_checks_service_check'] loop
    select array_agg(distinct m[1]) into svc
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
      where c.conname = cname;
    if svc is null then raise exception 'The % check is missing.', cname; end if;
    if not ('brevo' = any (svc) and 'onesignal' = any (svc)) then
      svc := array(select distinct unnest(svc || array['brevo', 'onesignal']) order by 1);
      allowed := (select string_agg(quote_literal(s), ', ') from unnest(svc) s);
      if cname = 'api_keys_service_check' then
        execute 'alter table public.api_keys drop constraint api_keys_service_check';
        execute format('alter table public.api_keys add constraint api_keys_service_check check (service in (%s))', allowed);
      else
        execute 'alter table public.integration_checks drop constraint integration_checks_service_check';
        execute format('alter table public.integration_checks add constraint integration_checks_service_check check (service in (%s))', allowed);
      end if;
    end if;
  end loop;
end $$;

-- 2. The services' settings row -----------------------------------------------------------------------------------------

create table if not exists public.service_settings (
  id boolean primary key default true check (id),
  -- The public UptimeRobot status page (or any https status page), shown in Admin, Health.
  uptime_status_url text check (uptime_status_url is null or (char_length(uptime_status_url) <= 300
    and uptime_status_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[A-Za-z0-9._~%/-]*)?$')),
  -- How many newsletter emails go out a day at most. Brevo's free plan allows 300.
  newsletter_daily_cap integer not null default 280 check (newsletter_daily_cap between 1 and 300),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.service_settings (id) values (true) on conflict (id) do nothing;
alter table public.service_settings enable row level security;
-- No reading rule: the Super Admin reads and saves it through the functions below.
revoke all on public.service_settings from anon, authenticated;
grant all on public.service_settings to service_role;

create or replace function private.service_settings_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('uptimeStatusUrl', s.uptime_status_url, 'newsletterDailyCap', s.newsletter_daily_cap,
    'brevoKeysSaved', private.service_module_ready('newsletter'),
    'oneSignalKeysSaved', private.service_module_ready('push_notifications'))
  from public.service_settings s
$$;

create or replace function public.service_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sees these settings.'; end if;
  return private.service_settings_json();
end $$;

create or replace function public.save_service_settings(settings jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare url text; cap integer;
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin changes these settings.'; end if;
  if settings ? 'uptimeStatusUrl' then
    url := nullif(btrim(coalesce(settings->>'uptimeStatusUrl', '')), '');
    if url is not null and (char_length(url) > 300 or url !~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[A-Za-z0-9._~%/-]*)?$') then
      raise exception 'Paste the status page''s full address, starting with https://.';
    end if;
    update public.service_settings set uptime_status_url = url, updated_at = now(), updated_by = auth.uid();
  end if;
  if settings ? 'newsletterDailyCap' then
    begin cap := (settings->>'newsletterDailyCap')::integer; exception when others then cap := null; end;
    if cap is null or cap < 1 or cap > 300 then raise exception 'The daily limit is a number from 1 to 300 (Brevo''s free plan sends 300 a day).'; end if;
    update public.service_settings set newsletter_daily_cap = cap, updated_at = now(), updated_by = auth.uid();
  end if;
  perform private.write_audit('operations', 'Changed the outside services'' settings');
  return private.service_settings_json();
end $$;

-- Admin, Health shows the status page link.
create or replace function public.uptime_status_url() returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then return null; end if;
  return (select s.uptime_status_url from public.service_settings s);
end $$;

-- 3. Switches, off until their keys are saved -----------------------------------------------------------------------------

insert into public.community_modules (id, enabled) values ('newsletter', false), ('push_notifications', false) on conflict (id) do nothing;

-- These two join the free services' switches (file 50, 20261117300000_service_modules.sql): a switch turns on only once
-- its keys are saved, and removing one of its keys turns it off. The three functions are written out whole, with every
-- module file 50 had.
create or replace function private.service_module_keys(module text) returns text[]
language sql immutable set search_path = '' as $$
  select case module
    when 'turnstile' then array['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY']
    when 'posthog' then array['POSTHOG_PROJECT_TOKEN']
    when 'realtime_video' then array['CLOUDFLARE_REALTIME_APP_ID', 'CLOUDFLARE_REALTIME_APP_SECRET']
    when 'web_analytics' then array['CLOUDFLARE_WEB_ANALYTICS_TOKEN']
    when 'newsletter' then array['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME']
    when 'push_notifications' then array['ONESIGNAL_APP_ID', 'ONESIGNAL_API_KEY']
  end
$$;

create or replace function private.guard_service_module() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.enabled and not old.enabled and private.service_module_keys(new.id) is not null and not private.service_module_ready(new.id) then
    raise exception '%', case new.id
      when 'turnstile' then 'Save the Turnstile site key and secret key in Admin, API keys first.'
      when 'posthog' then 'Save the PostHog project token in Admin, API keys first.'
      when 'web_analytics' then 'Save the Cloudflare Web Analytics site token in Admin, API keys first.'
      when 'newsletter' then 'Save the Brevo API key, sender email and sender name in Admin, API keys first.'
      when 'push_notifications' then 'Save the OneSignal App ID and App API key in Admin, API keys first.'
      else 'Save the Cloudflare Realtime app ID and app secret in Admin, API keys first.' end;
  end if;
  return new;
end $$;

create or replace function private.service_module_key_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.community_modules m set enabled = false, updated_at = now()
    where m.enabled and m.id in ('turnstile', 'posthog', 'realtime_video', 'web_analytics', 'newsletter', 'push_notifications')
      and old.name = any (private.service_module_keys(m.id));
  return old;
end $$;

-- The OneSignal App ID is a public value (it sits in the page to ask the browser's permission).
create or replace function private.public_key_value(key_name text) returns text
language sql stable security definer set search_path = '' as $$
  select nullif(d.decrypted_secret, '') from public.api_keys k join vault.decrypted_secrets d on d.id = k.vault_id
  where k.name = key_name and key_name in ('TURNSTILE_SITE_KEY', 'POSTHOG_PROJECT_TOKEN', 'POSTHOG_REGION', 'CLOUDFLARE_WEB_ANALYTICS_TOKEN', 'ONESIGNAL_APP_ID')
$$;

-- 4. The newsletter -------------------------------------------------------------------------------------------------------

alter table public.account_settings add column if not exists newsletter_opt_in boolean not null default false;

create table if not exists public.newsletter_issues (
  id uuid primary key default gen_random_uuid(),
  subject text not null check (char_length(btrim(subject)) between 1 and 150 and subject !~ '[\r\n]'),
  -- Plain text: blank lines make paragraphs and web addresses become links. Turned into safe HTML when sent.
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  status text not null default 'draft' check (status in ('draft', 'sending', 'sent', 'cancelled')),
  recipients integer not null default 0,
  sent integer not null default 0,
  failed integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  queued_at timestamptz,
  finished_at timestamptz
);
create index if not exists newsletter_issues_newest on public.newsletter_issues (created_at desc);

create table if not exists public.newsletter_deliveries (
  id bigint generated always as identity primary key,
  issue_id uuid not null references public.newsletter_issues (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- A test copy to the Super Admin, sent before the real thing.
  is_test boolean not null default false,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  claimed_at timestamptz,
  sent_at timestamptz,
  provider_message_id text check (char_length(provider_message_id) <= 200),
  last_error text check (char_length(last_error) <= 300),
  created_at timestamptz not null default now()
);
create unique index if not exists newsletter_deliveries_once on public.newsletter_deliveries (issue_id, profile_id) where not is_test;
create index if not exists newsletter_deliveries_waiting on public.newsletter_deliveries (status, id) where status in ('queued', 'sending');

-- How many went out each day (New York time), for the daily cap.
create table if not exists public.newsletter_daily (
  day date primary key,
  sent integer not null default 0
);

create table if not exists public.newsletter_unsubscribes (
  token_hash bytea primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists newsletter_unsubscribes_member on public.newsletter_unsubscribes (profile_id);

alter table public.newsletter_issues enable row level security;
alter table public.newsletter_deliveries enable row level security;
alter table public.newsletter_daily enable row level security;
alter table public.newsletter_unsubscribes enable row level security;
-- No reading rules: the Super Admin uses the functions below, the sender uses the service role.
revoke all on public.newsletter_issues, public.newsletter_deliveries, public.newsletter_daily, public.newsletter_unsubscribes from anon, authenticated;
grant all on public.newsletter_issues, public.newsletter_deliveries, public.newsletter_daily, public.newsletter_unsubscribes to service_role;

create or replace function private.newsletter_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'America/New_York')::date $$;

-- Who gets the newsletter: real, active members who said yes. Never AI accounts or demo people.
create or replace function private.newsletter_audience() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p join public.account_settings s on s.profile_id = p.id
  where s.newsletter_opt_in and p.deleted_at is null and p.trashed_at is null and not p.is_ai and not p.is_demo
$$;

create or replace function private.newsletter_status_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'moduleOn', private.service_module_on('newsletter'),
    'keysSaved', private.service_module_ready('newsletter'),
    'subscribers', (select count(*) from private.newsletter_audience()),
    'dailyCap', (select s.newsletter_daily_cap from public.service_settings s),
    'sentToday', coalesce((select d.sent from public.newsletter_daily d where d.day = private.newsletter_today()), 0),
    'waiting', (select count(*) from public.newsletter_deliveries d where d.status in ('queued', 'sending') and not d.is_test),
    -- The text only for drafts (the ones that can still be edited), to keep this small.
    'issues', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'subject', i.subject, 'body', case when i.status = 'draft' then i.body end, 'status', i.status,
        'testSent', exists (select 1 from public.newsletter_deliveries d where d.issue_id = i.id and d.is_test and d.status = 'sent'),
        'testWaiting', exists (select 1 from public.newsletter_deliveries d where d.issue_id = i.id and d.is_test and d.status in ('queued', 'sending')),
        'recipients', i.recipients, 'sent', i.sent, 'failed', i.failed, 'createdAt', i.created_at, 'updatedAt', i.updated_at,
        'queuedAt', i.queued_at, 'finishedAt', i.finished_at,
        'waiting', (select count(*) from public.newsletter_deliveries d where d.issue_id = i.id and d.status in ('queued', 'sending') and not d.is_test))
      order by i.created_at desc) from (select * from public.newsletter_issues order by created_at desc limit 30) i), '[]'::jsonb))
$$;

create or replace function private.require_newsletter_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin writes and sends the newsletter.'; end if;
end $$;

create or replace function public.newsletter_admin_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_newsletter_admin();
  return private.newsletter_status_json();
end $$;

create or replace function public.save_newsletter_draft(issue uuid, subject text, body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s text := btrim(coalesce(subject, '')); b text := btrim(coalesce(body, '')); cur public.newsletter_issues;
begin
  perform private.require_newsletter_admin();
  if s = '' then raise exception 'Give the newsletter a subject.'; end if;
  if char_length(s) > 150 or s ~ '[\r\n]' then raise exception 'Keep the subject to one line of up to 150 characters.'; end if;
  if b = '' then raise exception 'Write the newsletter before saving it.'; end if;
  if char_length(b) > 20000 then raise exception 'Keep the newsletter under 20,000 characters.'; end if;
  if issue is null then
    insert into public.newsletter_issues (subject, body, created_by) values (s, b, auth.uid());
  else
    select * into cur from public.newsletter_issues i where i.id = issue for update;
    if cur.id is null then raise exception 'That newsletter isn''t there any more.'; end if;
    if cur.status <> 'draft' then raise exception 'That newsletter has been sent, so it can''t be changed.'; end if;
    update public.newsletter_issues set subject = s, body = b, updated_at = now() where id = issue;
    -- A changed draft needs a new test copy before it can be sent.
    if s is distinct from cur.subject or b is distinct from cur.body then
      delete from public.newsletter_deliveries where issue_id = issue and is_test and status in ('sent', 'failed', 'skipped');
    end if;
  end if;
  return private.newsletter_status_json();
end $$;

create or replace function public.delete_newsletter_draft(issue uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_newsletter_admin();
  if exists (select 1 from public.newsletter_issues i where i.id = issue and i.status <> 'draft') then
    raise exception 'Only drafts can be deleted.';
  end if;
  delete from public.newsletter_issues where id = issue;
  return private.newsletter_status_json();
end $$;

-- A copy to the Super Admin first. It counts toward the day's limit like any other email.
create or replace function public.send_newsletter_test(issue uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_newsletter_admin();
  if not private.service_module_on('newsletter') then raise exception 'Switch the Newsletter on in Admin, Modules first.'; end if;
  if not exists (select 1 from public.newsletter_issues i where i.id = issue and i.status = 'draft') then raise exception 'Only a draft can be tested.'; end if;
  if exists (select 1 from public.newsletter_deliveries d where d.issue_id = issue and d.is_test and d.status in ('queued', 'sending')) then
    raise exception 'A test copy is already on its way.';
  end if;
  insert into public.newsletter_deliveries (issue_id, profile_id, is_test) values (issue, auth.uid(), true);
  return private.newsletter_status_json();
end $$;

create or replace function public.send_newsletter(issue uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cur public.newsletter_issues; n integer;
begin
  perform private.require_newsletter_admin();
  if not private.service_module_on('newsletter') then raise exception 'Switch the Newsletter on in Admin, Modules first.'; end if;
  select * into cur from public.newsletter_issues i where i.id = issue for update;
  if cur.id is null then raise exception 'That newsletter isn''t there any more.'; end if;
  if cur.status <> 'draft' then raise exception 'That newsletter has already been sent.'; end if;
  -- A test copy must have reached the Super Admin first, so a Brevo setup mistake shows up on one email, not on all.
  if not exists (select 1 from public.newsletter_deliveries d where d.issue_id = issue and d.is_test and d.status = 'sent') then
    raise exception 'Send yourself a test copy first, and send this once it has arrived.';
  end if;
  insert into public.newsletter_deliveries (issue_id, profile_id)
    select issue, a from private.newsletter_audience() a on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Nobody has signed up for the newsletter yet, so there is no one to send it to.'; end if;
  update public.newsletter_issues set status = 'sending', recipients = n, queued_at = now(), updated_at = now() where id = issue;
  perform private.write_audit('operations', 'Sent the newsletter "' || left(cur.subject, 80) || '" to ' || n || ' members');
  return private.newsletter_status_json();
end $$;

-- Stops what hasn't gone out yet. Emails already sent stay sent.
create or replace function public.cancel_newsletter(issue uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_newsletter_admin();
  if not exists (select 1 from public.newsletter_issues i where i.id = issue and i.status = 'sending') then raise exception 'Only a newsletter that is still sending can be stopped.'; end if;
  update public.newsletter_deliveries set status = 'skipped' where issue_id = issue and status = 'queued';
  update public.newsletter_issues set status = 'cancelled', finished_at = now(), updated_at = now() where id = issue;
  perform private.write_audit('operations', 'Stopped sending a newsletter');
  return private.newsletter_status_json();
end $$;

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

-- The sender's side (service role only) ----------------------------------------------------------------------------------

-- Hands out up to `max_rows` emails to send now, never more than what's left of today's cap. Claims left hanging for
-- 15 minutes (a crashed run) go back in the queue. Each row carries a fresh unsubscribe token (only its hash is kept).
create or replace function public.newsletter_claim_batch(max_rows integer default 50) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  room integer;
  out jsonb := '[]'::jsonb;
  r record;
  token text;
begin
  -- One run at a time, so two runs together can't pass the daily cap.
  perform pg_advisory_xact_lock(hashtext('ifc_newsletter_claim'));
  if not private.service_module_on('newsletter') then return jsonb_build_object('rows', out, 'reason', 'off'); end if;
  update public.newsletter_deliveries set status = 'queued', claimed_at = null where status = 'sending' and claimed_at < now() - interval '15 minutes';
  room := (select s.newsletter_daily_cap from public.service_settings s)
    - coalesce((select d.sent from public.newsletter_daily d where d.day = private.newsletter_today()), 0)
    - (select count(*) from public.newsletter_deliveries d where d.status = 'sending');
  room := least(greatest(room, 0), greatest(coalesce(max_rows, 50), 0), 200);
  if room = 0 then return jsonb_build_object('rows', out, 'reason', 'daily_cap'); end if;
  for r in
    select d.id, d.issue_id, d.profile_id, d.is_test, i.subject, i.body, p.display_name
    from public.newsletter_deliveries d
    join public.newsletter_issues i on i.id = d.issue_id
    join public.profiles p on p.id = d.profile_id
    where d.status = 'queued' and (d.is_test or i.status = 'sending')
    order by d.is_test desc, d.id
    limit room
    for update of d skip locked
  loop
    -- Someone who has left, gone to the trash or said no since the send is skipped.
    if not r.is_test and not exists (select 1 from private.newsletter_audience() a where a = r.profile_id) then
      update public.newsletter_deliveries set status = 'skipped' where id = r.id;
      continue;
    end if;
    token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    insert into public.newsletter_unsubscribes (token_hash, profile_id) values (sha256(convert_to(token, 'UTF8')), r.profile_id);
    update public.newsletter_deliveries set status = 'sending', claimed_at = now() where id = r.id;
    out := out || jsonb_build_object('id', r.id, 'issueId', r.issue_id, 'profileId', r.profile_id, 'isTest', r.is_test,
      'subject', r.subject, 'body', r.body, 'name', r.display_name, 'unsubscribeToken', token);
  end loop;
  perform private.newsletter_finish_issues();
  return jsonb_build_object('rows', out, 'reason', case when jsonb_array_length(out) = 0 then 'empty' else null end);
end $$;

create or replace function private.newsletter_finish_issues() returns void
language sql security definer set search_path = '' as $$
  update public.newsletter_issues i set status = 'sent', finished_at = now(), updated_at = now()
  where i.status = 'sending' and not exists (select 1 from public.newsletter_deliveries d where d.issue_id = i.id and not d.is_test and d.status in ('queued', 'sending'))
$$;

-- The result for one email. A failure Brevo may accept later (rate limit, outage) goes back in the queue.
create or replace function public.newsletter_mark(delivery bigint, outcome text, message_id text default null, error text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.newsletter_deliveries;
begin
  select * into d from public.newsletter_deliveries x where x.id = delivery for update;
  if d.id is null or d.status <> 'sending' then return; end if;
  if outcome = 'sent' then
    update public.newsletter_deliveries set status = 'sent', sent_at = now(), provider_message_id = left(message_id, 200), last_error = null where id = delivery;
    insert into public.newsletter_daily (day, sent) values (private.newsletter_today(), 1) on conflict (day) do update set sent = public.newsletter_daily.sent + 1;
    if not d.is_test then update public.newsletter_issues set sent = sent + 1 where id = d.issue_id; end if;
  elsif outcome = 'retry' then
    update public.newsletter_deliveries set status = 'queued', claimed_at = null, last_error = left(error, 300) where id = delivery;
  else
    update public.newsletter_deliveries set status = 'failed', last_error = left(coalesce(error, 'Brevo refused it'), 300) where id = delivery;
    if not d.is_test then update public.newsletter_issues set failed = failed + 1 where id = d.issue_id; end if;
  end if;
  perform private.newsletter_finish_issues();
end $$;

-- Leaving the community removes newsletter links and waiting copies with the member (cascades); nothing else to do.

-- Grants ----------------------------------------------------------------------------------------------------------------

revoke execute on function private.service_settings_json(), private.newsletter_today(), private.newsletter_audience(), private.newsletter_status_json(),
  private.require_newsletter_admin(), private.newsletter_finish_issues() from public, anon, authenticated;
revoke execute on function public.service_settings(), public.save_service_settings(jsonb), public.uptime_status_url(),
  public.newsletter_admin_status(), public.save_newsletter_draft(uuid, text, text), public.delete_newsletter_draft(uuid),
  public.send_newsletter_test(uuid), public.send_newsletter(uuid), public.cancel_newsletter(uuid), public.set_newsletter_opt_in(boolean),
  public.my_newsletter_opt_in(), public.unsubscribe_newsletter(text), public.newsletter_claim_batch(integer),
  public.newsletter_mark(bigint, text, text, text) from public, anon;
grant execute on function public.service_settings(), public.save_service_settings(jsonb), public.uptime_status_url(),
  public.newsletter_admin_status(), public.save_newsletter_draft(uuid, text, text), public.delete_newsletter_draft(uuid),
  public.send_newsletter_test(uuid), public.send_newsletter(uuid), public.cancel_newsletter(uuid), public.set_newsletter_opt_in(boolean),
  public.my_newsletter_opt_in() to authenticated;
grant execute on function public.unsubscribe_newsletter(text) to anon, authenticated;
revoke execute on function public.newsletter_claim_batch(integer), public.newsletter_mark(bigint, text, text, text) from authenticated;
grant execute on function public.newsletter_claim_batch(integer), public.newsletter_mark(bigint, text, text, text) to service_role;
