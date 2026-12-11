-- Newsletter sign-up for visitors who aren't members (Joey 2026-11-16: "Let's let non members subscribe to the
-- newsletter"), and the one-time "why you're getting this" line in a member's first issue. File 56. Safe to run more
-- than once. Needs files 53 and 55 first. Rollback: supabase/rollbacks/20261117530000_newsletter_public_signup.down.sql
--
-- 1. A switch, 'newsletter_signup' (Admin, Modules), on by default. The sign-up box shows while it and the Newsletter
--    are both on. Turning it off hides the box; people who already confirmed keep getting the newsletter.
-- 2. Double opt-in. A visitor types an email (the newsletter-signup function checks Turnstile when that module is on,
--    and passes the visitor's IP). newsletter_signup_request rate-limits by IP and by email and, when there is something
--    to send, hands back a one-time confirm token; the function emails the confirm link through Brevo. Only confirmed
--    addresses get the newsletter. Every outcome a visitor can see is the same whether or not the address is already on
--    the list, so nobody can check who is.
-- 3. What is kept: the email, when they asked (consented_at) and when they confirmed (confirmed_at). While they haven't
--    confirmed, the hash of their one-time confirm token; unconfirmed sign-ups go after 7 days. Rate limits keep hashes of
--    the IP and the email for one day. Someone who unsubscribes is removed; only a hash of their email stays, so that if
--    they later join as a member, the newsletter starts off for them.
-- 4. One-click unsubscribe in every email, as for members.
-- 5. A visitor who joins as a member with the same, confirmed email becomes one record: the member's switch takes their
--    choice, the visitor row goes, and no one is sent two copies (the audience also leaves out any visitor whose email
--    belongs to a member).
-- 6. Admin, Newsletter shows members and non-members separately, and the Super Admin can remove an address.
-- 7. A member's first issue opens with a line saying why they get it and that they can turn it off (claim batch: intro).
--
-- 8. Confirm emails have their own daily limit (50 by default, set in Admin, Newsletter), apart from the newsletter's
--    own; together they never pass Brevo's free 300 a day.
--
-- Rerun order: running file 53 or 55 again puts back their versions of functions this file changes, so whenever 53 or
-- 55 is run again, run this file again after them (53, 55, 56).

-- File 55 must have run first (it records members' own choices, which this file relies on).
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'account_settings' and column_name = 'newsletter_chosen_at') then
    raise exception 'Run file 55 (newsletter_on_by_default) first.';
  end if;
end $$;

-- 1. The switch --------------------------------------------------------------------------------------------------------
-- Sign-up is open only while the Newsletter is on with its Brevo keys saved (so the confirm email can go) and the
-- "I'm human" check (Turnstile) is on, against sign-up spam.

insert into public.community_modules (id, enabled) values ('newsletter_signup', true) on conflict (id) do nothing;

create or replace function private.newsletter_signup_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.service_module_on('newsletter') and private.service_module_ready('newsletter') and private.service_module_on('turnstile')
    and coalesce((select m.enabled from public.community_modules m where m.id = 'newsletter_signup'), false)
$$;

create or replace function private.newsletter_email_hash(email text) returns bytea
language sql immutable set search_path = '' as $$ select sha256(convert_to('ifc-newsletter:' || lower(btrim(coalesce(email, ''))), 'UTF8')) $$;

-- The member who has this email (signed in with it), if any.
create or replace function private.newsletter_member_with_email(address text) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.id from auth.users u join public.profiles p on p.id = u.id
  where lower(u.email) = lower(btrim(address)) and p.deleted_at is null
  order by p.created_at limit 1
$$;

-- 2 and 3. Tables ---------------------------------------------------------------------------------------------------------

create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 6 and 254 and email = lower(btrim(email))),
  consented_at timestamptz not null default now(),
  confirmed_at timestamptz,
  -- Only until they confirm.
  confirm_token_hash bytea
);
create unique index if not exists newsletter_subscribers_email on public.newsletter_subscribers (email);
create unique index if not exists newsletter_subscribers_token on public.newsletter_subscribers (confirm_token_hash) where confirm_token_hash is not null;

-- People who unsubscribed (a hash of the email only).
create table if not exists public.newsletter_optouts (
  email_hash bytea primary key,
  created_at timestamptz not null default now()
);

-- Sign-up attempts, for the rate limits. Kept one day.
create table if not exists public.newsletter_signup_attempts (
  id bigint generated always as identity primary key,
  ip_hash bytea,
  email_hash bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists newsletter_signup_attempts_ip on public.newsletter_signup_attempts (ip_hash, created_at);
create index if not exists newsletter_signup_attempts_email on public.newsletter_signup_attempts (email_hash, created_at);

alter table public.newsletter_subscribers enable row level security;
alter table public.newsletter_optouts enable row level security;
alter table public.newsletter_signup_attempts enable row level security;
revoke all on public.newsletter_subscribers, public.newsletter_optouts, public.newsletter_signup_attempts from anon, authenticated;
grant all on public.newsletter_subscribers, public.newsletter_optouts, public.newsletter_signup_attempts to service_role;

-- 8. Confirm emails' own daily limit, and today's count of them.
alter table public.service_settings add column if not exists newsletter_confirm_cap integer not null default 50;
alter table public.newsletter_daily add column if not exists confirms integer not null default 0;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'service_settings_confirm_cap_range') then
    alter table public.service_settings add constraint service_settings_confirm_cap_range check (newsletter_confirm_cap between 1 and 300);
  end if;
end $$;

-- Brevo's free plan: 300 emails a day, newsletters and confirm emails together.
create or replace function private.newsletter_brevo_room() returns integer
language sql stable security definer set search_path = '' as $$
  select 300 - coalesce((select d.sent + d.confirms from public.newsletter_daily d where d.day = private.newsletter_today()), 0)
$$;

create or replace function private.service_settings_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('uptimeStatusUrl', s.uptime_status_url, 'newsletterDailyCap', s.newsletter_daily_cap,
    'newsletterConfirmCap', s.newsletter_confirm_cap,
    'brevoKeysSaved', private.service_module_ready('newsletter'),
    'oneSignalKeysSaved', private.service_module_ready('push_notifications'))
  from public.service_settings s
$$;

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
  if settings ? 'newsletterConfirmCap' then
    begin cap := (settings->>'newsletterConfirmCap')::integer; exception when others then cap := null; end;
    if cap is null or cap < 1 or cap > 300 then raise exception 'The confirm emails'' daily limit is a number from 1 to 300.'; end if;
    update public.service_settings set newsletter_confirm_cap = cap, updated_at = now(), updated_by = auth.uid();
  end if;
  perform private.write_audit('operations', 'Changed the outside services'' settings');
  return private.service_settings_json();
end $$;

-- A delivery and an unsubscribe link belong to a member or to a visitor.
alter table public.newsletter_deliveries alter column profile_id drop not null;
alter table public.newsletter_deliveries add column if not exists subscriber_id uuid references public.newsletter_subscribers (id) on delete cascade;
create unique index if not exists newsletter_deliveries_once_visitor on public.newsletter_deliveries (issue_id, subscriber_id) where not is_test and subscriber_id is not null;
alter table public.newsletter_unsubscribes alter column profile_id drop not null;
-- A visitor's link points at the hash of their email, so it keeps working (and keeps saying yes) after they're removed.
alter table public.newsletter_unsubscribes add column if not exists email_hash bytea;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'newsletter_deliveries_one_person') then
    alter table public.newsletter_deliveries add constraint newsletter_deliveries_one_person check (num_nonnulls(profile_id, subscriber_id) = 1);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'newsletter_unsubscribes_one_person') then
    alter table public.newsletter_unsubscribes add constraint newsletter_unsubscribes_one_person check (num_nonnulls(profile_id, email_hash) = 1);
  end if;
end $$;

-- Who gets it --------------------------------------------------------------------------------------------------------------

-- Confirmed visitors, leaving out anyone whose email belongs to a member (the member's own switch decides for them).
create or replace function private.newsletter_visitor_audience() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select s.id from public.newsletter_subscribers s
  where s.confirmed_at is not null
    and not exists (select 1 from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = s.email and p.deleted_at is null)
$$;

-- 6. Admin -------------------------------------------------------------------------------------------------------------------

create or replace function private.newsletter_status_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'moduleOn', private.service_module_on('newsletter'),
    'keysSaved', private.service_module_ready('newsletter'),
    'signupOn', private.newsletter_signup_on(),
    'memberSubscribers', (select count(*) from private.newsletter_audience()),
    'visitorSubscribers', (select count(*) from private.newsletter_visitor_audience()),
    'visitorsWaiting', (select count(*) from public.newsletter_subscribers s where s.confirmed_at is null),
    'subscribers', (select count(*) from private.newsletter_audience()) + (select count(*) from private.newsletter_visitor_audience()),
    'dailyCap', (select s.newsletter_daily_cap from public.service_settings s),
    'sentToday', coalesce((select d.sent from public.newsletter_daily d where d.day = private.newsletter_today()), 0),
    'confirmsToday', coalesce((select d.confirms from public.newsletter_daily d where d.day = private.newsletter_today()), 0),
    'confirmCap', (select s.newsletter_confirm_cap from public.service_settings s),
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

-- Non-member addresses for Admin, newest first, optionally matching a search. At most 50.
create or replace function public.newsletter_visitors(search text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(search, '')));
begin
  perform private.require_newsletter_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'email', s.email, 'consentedAt', s.consented_at, 'confirmedAt', s.confirmed_at) order by s.consented_at desc)
    from (select * from public.newsletter_subscribers x
          where q = '' or position(q in x.email) > 0
          order by x.consented_at desc limit 50) s), '[]'::jsonb);
end $$;

create or replace function public.remove_newsletter_visitor(visitor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_newsletter_admin();
  if exists (select 1 from public.newsletter_subscribers where id = visitor) then
    perform private.newsletter_drop_visitor(visitor);
    perform private.write_audit('operations', 'Removed an address from the newsletter');
  end if;
  return private.newsletter_status_json();
end $$;

-- Sending ----------------------------------------------------------------------------------------------------------------

create or replace function public.send_newsletter(issue uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cur public.newsletter_issues; members integer; visitors integer;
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
  get diagnostics members = row_count;
  insert into public.newsletter_deliveries (issue_id, subscriber_id)
    select issue, v from private.newsletter_visitor_audience() v on conflict do nothing;
  get diagnostics visitors = row_count;
  if members + visitors = 0 then raise exception 'No one gets the newsletter right now, so there is no one to send it to.'; end if;
  update public.newsletter_issues set status = 'sending', recipients = members + visitors, queued_at = now(), updated_at = now() where id = issue;
  perform private.write_audit('operations', 'Sent the newsletter "' || left(cur.subject, 80) || '" to ' || members || ' members and ' || visitors || ' others');
  return private.newsletter_status_json();
end $$;

-- Hands out up to `max_rows` emails to send now, never more than what's left of today's cap. Claims left hanging for
-- 15 minutes (a crashed run) go back in the queue. Each row carries a fresh unsubscribe token (only its hash is kept),
-- whether it goes to a member or to a visitor (kind), the visitor's email (members' come from their sign-in), and for a
-- member's first newsletter, intro: the line saying why they get it.
create or replace function public.newsletter_claim_batch(max_rows integer default 50) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  room integer;
  out jsonb := '[]'::jsonb;
  r record;
  token text;
  first_one boolean;
begin
  -- One run at a time, so two runs together can't pass the daily cap.
  perform pg_advisory_xact_lock(hashtext('ifc_newsletter_claim'));
  if not private.service_module_on('newsletter') then return jsonb_build_object('rows', out, 'reason', 'off'); end if;
  update public.newsletter_deliveries set status = 'queued', claimed_at = null where status = 'sending' and claimed_at < now() - interval '15 minutes';
  perform private.newsletter_prune_visitors();
  room := least((select s.newsletter_daily_cap from public.service_settings s)
      - coalesce((select d.sent from public.newsletter_daily d where d.day = private.newsletter_today()), 0),
      private.newsletter_brevo_room())
    - (select count(*) from public.newsletter_deliveries d where d.status = 'sending');
  room := least(greatest(room, 0), greatest(coalesce(max_rows, 50), 0), 200);
  if room = 0 then return jsonb_build_object('rows', out, 'reason', 'daily_cap'); end if;
  for r in
    select d.id, d.issue_id, d.profile_id, d.subscriber_id, d.is_test, i.subject, i.body, p.display_name, s.email as visitor_email
    from public.newsletter_deliveries d
    join public.newsletter_issues i on i.id = d.issue_id
    left join public.profiles p on p.id = d.profile_id
    left join public.newsletter_subscribers s on s.id = d.subscriber_id
    where d.status = 'queued' and (d.is_test or i.status = 'sending')
    order by d.is_test desc, d.id
    limit room
    for update of d skip locked
  loop
    -- Someone who has left, gone to the trash or said no since the send is skipped.
    if not r.is_test and (
         (r.profile_id is not null and not exists (select 1 from private.newsletter_audience() a where a = r.profile_id))
      or (r.subscriber_id is not null and (
            not exists (select 1 from public.newsletter_subscribers s where s.id = r.subscriber_id and s.confirmed_at is not null)
            or private.newsletter_member_with_email(r.visitor_email) is not null))) then
      update public.newsletter_deliveries set status = 'skipped' where id = r.id;
      continue;
    end if;
    token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    if r.profile_id is not null then
      insert into public.newsletter_unsubscribes (token_hash, profile_id) values (sha256(convert_to(token, 'UTF8')), r.profile_id);
      first_one := not exists (select 1 from public.newsletter_deliveries x where x.profile_id = r.profile_id and not x.is_test and x.status = 'sent');
    else
      insert into public.newsletter_unsubscribes (token_hash, email_hash) values (sha256(convert_to(token, 'UTF8')), private.newsletter_email_hash(r.visitor_email));
      first_one := false;
    end if;
    update public.newsletter_deliveries set status = 'sending', claimed_at = now() where id = r.id;
    out := out || jsonb_build_object('id', r.id, 'issueId', r.issue_id, 'profileId', r.profile_id, 'isTest', r.is_test,
      'kind', case when r.profile_id is not null then 'member' else 'visitor' end,
      'email', r.visitor_email, 'intro', first_one,
      'subject', r.subject, 'body', r.body, 'name', r.display_name, 'unsubscribeToken', token);
  end loop;
  perform private.newsletter_finish_issues();
  return jsonb_build_object('rows', out, 'reason', case when jsonb_array_length(out) = 0 then 'empty' else null end);
end $$;

-- Takes a visitor off the list. A copy that is being sent right now keeps its row until it's marked (so it is counted);
-- the visitor is only unconfirmed then, which takes them out of every send, and the 7-day clean-up removes them.
create or replace function private.newsletter_drop_visitor(visitor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.newsletter_deliveries d where d.subscriber_id = visitor and d.status = 'sending') then
    update public.newsletter_subscribers set confirmed_at = null, confirm_token_hash = null, consented_at = least(consented_at, now() - interval '8 days') where id = visitor;
    update public.newsletter_deliveries set status = 'skipped' where subscriber_id = visitor and status = 'queued';
  else
    delete from public.newsletter_subscribers where id = visitor;
  end if;
end $$;

-- Sign-ups never confirmed, and visitors who left while a copy was on its way to them, go after 7 days. A visitor whose
-- copy is still being sent stays until that copy is done, so its delivery row isn't lost mid-send. Run at each sign-up
-- and at the start of each sending run (every 10 minutes), so an address that left doesn't wait for the next sign-up.
create or replace function private.newsletter_prune_visitors() returns void
language sql security definer set search_path = '' as $$
  delete from public.newsletter_subscribers s where s.confirmed_at is null and s.consented_at < now() - interval '7 days'
    and not exists (select 1 from public.newsletter_deliveries d where d.subscriber_id = s.id and d.status = 'sending')
$$;

-- 4. One-click unsubscribe: anyone holding the link may only turn that person's newsletter off. A member's switch goes
-- off; a visitor is removed and only a hash of their email stays.
create or replace function public.unsubscribe_newsletter(token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare u public.newsletter_unsubscribes;
begin
  select * into u from public.newsletter_unsubscribes x where x.token_hash = sha256(convert_to(coalesce(token, ''), 'UTF8'));
  if u.token_hash is null then return false; end if;
  if u.profile_id is not null then
    insert into public.account_settings (profile_id, newsletter_opt_in, newsletter_chosen_at) values (u.profile_id, false, now())
      on conflict (profile_id) do update set newsletter_opt_in = false, newsletter_chosen_at = now();
    update public.newsletter_deliveries set status = 'skipped' where profile_id = u.profile_id and status = 'queued' and not is_test;
  else
    insert into public.newsletter_optouts (email_hash) values (u.email_hash) on conflict do nothing;
    perform private.newsletter_drop_visitor(s.id) from public.newsletter_subscribers s where private.newsletter_email_hash(s.email) = u.email_hash;
  end if;
  return true;
end $$;

-- 2. Signing up ----------------------------------------------------------------------------------------------------------

-- What the page needs to show the sign-up box (anyone may ask).
create or replace function public.newsletter_signup_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('available', private.newsletter_signup_on(), 'humanCheck', private.service_module_on('turnstile'))
$$;

-- Called by the newsletter-signup function (service role) after its Turnstile check. result:
--   off: sign-up is closed; invalid: not an email address; slow_down: too many sign-ups from this IP in the last hour;
--   busy: today's emails are used up; ok: nothing to send (already on the list, or too many tries for this address
--   today); send: email the confirm link with the token. The page shows ok and send the same way.
create or replace function public.newsletter_signup_request(address text, ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e text := lower(btrim(coalesce(address, '')));
  eh bytea; ih bytea; tok text; member uuid; sub public.newsletter_subscribers;
begin
  if not private.newsletter_signup_on() then return jsonb_build_object('result', 'off'); end if;
  if char_length(e) > 254 or e !~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$' then return jsonb_build_object('result', 'invalid'); end if;
  eh := private.newsletter_email_hash(e);
  ih := case when nullif(btrim(coalesce(ip, '')), '') is null then null else sha256(convert_to('ifc-newsletter-ip:' || btrim(ip), 'UTF8')) end;
  -- Old attempts and sign-ups never confirmed go.
  delete from public.newsletter_signup_attempts where created_at < now() - interval '1 day';
  perform private.newsletter_prune_visitors();
  if ih is not null and (select count(*) from public.newsletter_signup_attempts a where a.ip_hash = ih and a.created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('result', 'slow_down');
  end if;
  -- Confirm emails' own daily limit (Admin), and Brevo's 300 a day with the newsletter.
  if coalesce((select d.confirms from public.newsletter_daily d where d.day = private.newsletter_today()), 0)
       >= coalesce((select s.newsletter_confirm_cap from public.service_settings s), 50)
     or private.newsletter_brevo_room() <= 0 then
    return jsonb_build_object('result', 'busy');
  end if;
  insert into public.newsletter_signup_attempts (ip_hash, email_hash) values (ih, eh);
  -- At most three confirm emails a day to one address.
  if (select count(*) from public.newsletter_signup_attempts a where a.email_hash = eh and a.created_at > now() - interval '1 day') > 3 then
    return jsonb_build_object('result', 'ok');
  end if;
  member := private.newsletter_member_with_email(e);
  -- A member who already gets it, or a visitor already confirmed: nothing to send.
  if member is not null and coalesce((select s.newsletter_opt_in from public.account_settings s where s.profile_id = member), true) then
    return jsonb_build_object('result', 'ok');
  end if;
  select * into sub from public.newsletter_subscribers s where s.email = e for update;
  if member is null and sub.confirmed_at is not null then return jsonb_build_object('result', 'ok'); end if;
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.newsletter_subscribers (email, consented_at, confirm_token_hash) values (e, now(), sha256(convert_to(tok, 'UTF8')))
    on conflict (email) do update set consented_at = now(), confirm_token_hash = excluded.confirm_token_hash;
  return jsonb_build_object('result', 'send', 'email', e, 'token', tok);
end $$;

-- The function calls this after Brevo took a confirm email, so it counts toward the confirm emails' daily limit.
create or replace function public.newsletter_count_sent() returns void
language sql security definer set search_path = '' as $$
  insert into public.newsletter_daily (day, confirms) values (private.newsletter_today(), 1) on conflict (day) do update set confirms = public.newsletter_daily.confirms + 1
$$;

-- The confirm page's button. A link more than 3 days old no longer works. Confirming as a member's email turns that
-- member's newsletter on (it was their choice) instead of keeping a second record.
create or replace function public.confirm_newsletter_signup(token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare sub public.newsletter_subscribers; member uuid;
begin
  if coalesce(token, '') !~ '^[0-9a-f]{64}$' then return false; end if;
  select * into sub from public.newsletter_subscribers s where s.confirm_token_hash = sha256(convert_to(token, 'UTF8')) for update;
  if sub.id is null or sub.consented_at < now() - interval '3 days' then return false; end if;
  delete from public.newsletter_optouts where email_hash = private.newsletter_email_hash(sub.email);
  member := private.newsletter_member_with_email(sub.email);
  if member is not null then
    insert into public.account_settings (profile_id, newsletter_opt_in, newsletter_chosen_at) values (member, true, now())
      on conflict (profile_id) do update set newsletter_opt_in = true, newsletter_chosen_at = now();
    delete from public.newsletter_subscribers where id = sub.id;
  else
    update public.newsletter_subscribers set confirmed_at = coalesce(confirmed_at, now()), confirm_token_hash = null where id = sub.id;
  end if;
  return true;
end $$;

-- 5. Joining as a member with a confirmed email that was on the visitor list (or had unsubscribed): one record, with
-- their choice. Runs after the account's profile is made (on_auth_user_created sorts first).
create or replace function private.newsletter_merge_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(new.email, '')));
begin
  if e = '' or new.email_confirmed_at is null then return new; end if;
  if not exists (select 1 from public.account_settings s where s.profile_id = new.id) then return new; end if;
  if exists (select 1 from public.newsletter_optouts o where o.email_hash = private.newsletter_email_hash(e)) then
    update public.account_settings set newsletter_opt_in = false, newsletter_chosen_at = now() where profile_id = new.id and newsletter_chosen_at is null;
    delete from public.newsletter_optouts where email_hash = private.newsletter_email_hash(e);
  elsif exists (select 1 from public.newsletter_subscribers s where s.email = e and s.confirmed_at is not null) then
    update public.account_settings set newsletter_opt_in = true, newsletter_chosen_at = now() where profile_id = new.id and newsletter_chosen_at is null;
    delete from public.newsletter_subscribers where email = e;
  end if;
  return new;
end $$;
drop trigger if exists zz_newsletter_merge on auth.users;
create trigger zz_newsletter_merge after insert or update of email, email_confirmed_at on auth.users
  for each row execute function private.newsletter_merge_member();

-- Grants ---------------------------------------------------------------------------------------------------------------------

revoke execute on function private.newsletter_signup_on(), private.newsletter_member_with_email(text), private.newsletter_visitor_audience(), private.newsletter_drop_visitor(uuid), private.newsletter_prune_visitors(), private.newsletter_brevo_room(),
  private.newsletter_merge_member(), private.newsletter_email_hash(text) from public, anon, authenticated;
revoke execute on function public.newsletter_visitors(text), public.remove_newsletter_visitor(uuid), public.send_newsletter(uuid),
  public.newsletter_claim_batch(integer), public.unsubscribe_newsletter(text), public.newsletter_signup_config(),
  public.newsletter_signup_request(text, text), public.newsletter_count_sent(), public.confirm_newsletter_signup(text) from public;
grant execute on function public.newsletter_visitors(text), public.remove_newsletter_visitor(uuid), public.send_newsletter(uuid) to authenticated;
revoke execute on function public.newsletter_visitors(text), public.remove_newsletter_visitor(uuid), public.send_newsletter(uuid) from anon;
grant execute on function public.unsubscribe_newsletter(text), public.newsletter_signup_config(), public.confirm_newsletter_signup(text) to anon, authenticated;
revoke execute on function public.newsletter_claim_batch(integer), public.newsletter_signup_request(text, text), public.newsletter_count_sent() from anon, authenticated;
grant execute on function public.newsletter_claim_batch(integer), public.newsletter_signup_request(text, text), public.newsletter_count_sent() to service_role;
