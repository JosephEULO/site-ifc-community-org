-- Undo 20261117530000_newsletter_public_signup.sql: no more visitor sign-ups. Removes every visitor address and their
-- waiting copies, and puts back the newsletter functions from files 53 and 55. Members are not changed. Undo before 55.
drop trigger if exists zz_newsletter_merge on auth.users;
drop function if exists private.newsletter_merge_member();
drop function if exists public.confirm_newsletter_signup(text);
drop function if exists public.newsletter_count_sent();
drop function if exists public.newsletter_signup_request(text, text);
drop function if exists public.newsletter_signup_config();
drop function if exists public.remove_newsletter_visitor(uuid);
drop function if exists public.newsletter_visitors(text);
drop function if exists private.newsletter_drop_visitor(uuid);
drop function if exists private.newsletter_prune_visitors();

-- Files 53 and 55's versions.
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
  if n = 0 then raise exception 'Every member has turned the newsletter off, so there is no one to send it to.'; end if;
  update public.newsletter_issues set status = 'sending', recipients = n, queued_at = now(), updated_at = now() where id = issue;
  perform private.write_audit('operations', 'Sent the newsletter "' || left(cur.subject, 80) || '" to ' || n || ' members');
  return private.newsletter_status_json();
end $$;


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


do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'newsletter_deliveries' and column_name = 'subscriber_id') then
    execute 'delete from public.newsletter_deliveries where subscriber_id is not null';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'newsletter_unsubscribes' and column_name = 'email_hash') then
    execute 'delete from public.newsletter_unsubscribes where email_hash is not null';
  end if;
end $$;
alter table public.newsletter_deliveries drop constraint if exists newsletter_deliveries_one_person;
alter table public.newsletter_unsubscribes drop constraint if exists newsletter_unsubscribes_one_person;
drop index if exists public.newsletter_deliveries_once_visitor;
alter table public.newsletter_deliveries drop column if exists subscriber_id;
alter table public.newsletter_unsubscribes drop column if exists email_hash;
alter table public.newsletter_deliveries alter column profile_id set not null;
alter table public.newsletter_unsubscribes alter column profile_id set not null;
drop function if exists private.newsletter_visitor_audience();
drop function if exists private.newsletter_member_with_email(text);
drop function if exists private.newsletter_signup_on();
drop table if exists public.newsletter_signup_attempts;
drop table if exists public.newsletter_optouts;
drop table if exists public.newsletter_subscribers;
drop function if exists private.newsletter_email_hash(text);
delete from public.community_modules where id = 'newsletter_signup';
-- File 53's settings functions.
create or replace function private.service_settings_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('uptimeStatusUrl', s.uptime_status_url, 'newsletterDailyCap', s.newsletter_daily_cap,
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
  perform private.write_audit('operations', 'Changed the outside services'' settings');
  return private.service_settings_json();
end $$;


drop function if exists private.newsletter_brevo_room();
alter table public.service_settings drop constraint if exists service_settings_confirm_cap_range;
alter table public.service_settings drop column if exists newsletter_confirm_cap;
alter table public.newsletter_daily drop column if exists confirms;


revoke execute on function public.send_newsletter(uuid), public.newsletter_claim_batch(integer), public.unsubscribe_newsletter(text) from public;
grant execute on function public.send_newsletter(uuid) to authenticated;
grant execute on function public.unsubscribe_newsletter(text) to anon, authenticated;
grant execute on function public.newsletter_claim_batch(integer) to service_role;
