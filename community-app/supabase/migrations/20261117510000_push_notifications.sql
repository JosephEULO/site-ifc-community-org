-- Push notifications module (OneSignal web push; Services builder, Joey 2026-11-16). File 54. Safe to run more than once.
-- Needs file 53 (newsletter_module) first. Rollback: supabase/rollbacks/20261117510000_push_notifications.down.sql
--
-- A member turns push on in Settings: the browser asks their permission, then this records the yes. Nothing is sent
-- before that. Each new notification for that member (replies, mentions, messages, connection requests and the rest)
-- also goes in push_outbox, which the send-push function sends through OneSignal. Push follows the member's own
-- notification settings, because only notifications they want are made in the first place, and leaves out anything
-- from someone either of them has blocked. A push says who did what ("Maya replied to your post") and never carries
-- the words of a post or message. Reactions don't push (too many).

alter table public.account_settings add column if not exists push_opt_in boolean not null default false;

create table if not exists public.push_outbox (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  notification_id bigint references public.notifications (id) on delete cascade,
  heading text not null check (char_length(heading) between 1 and 60),
  body text not null check (char_length(body) between 1 and 120),
  -- Where tapping it leads, inside the site only.
  link text not null default '/notifications' check (char_length(link) <= 200 and link ~ '^/[A-Za-z0-9/_?=&-]*$'),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  last_error text check (char_length(last_error) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists push_outbox_waiting on public.push_outbox (status, id) where status in ('queued', 'sending');
create index if not exists push_outbox_member on public.push_outbox (profile_id, created_at desc);
alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from anon, authenticated;
grant all on public.push_outbox to service_role;

-- The words of a push: names and fixed words only.
create or replace function private.push_text(what text, actor uuid) returns text
language sql stable security definer set search_path = '' as $$
  select left(case what
    when 'mention' then who || ' mentioned you'
    when 'everyone' then who || ' posted to everyone'
    when 'reply' then who || ' replied to your post'
    when 'answer' then who || ' answered your question'
    when 'best_answer' then 'Your answer was picked as the best one'
    when 'message' then 'New message from ' || who
    when 'connection_request' then who || ' wants to connect with you'
    when 'connection_accepted' then who || ' accepted your connection request'
    when 'event_update' then 'An event you''re going to has changed'
    when 'waitlist_spot' then 'A spot opened up for you at an event'
    when 'space_post' then who || ' posted in one of your Spaces'
    when 'space_invite' then who || ' invited you to a Space'
    when 'space_request' then 'Someone asked to join your Space'
    when 'space_request_answer' then 'Your request to join a Space was answered'
    when 'join_request' then 'Someone asked to join your project'
    when 'join_answer' then 'Your request to join a project was answered'
    when 'application' then 'You have a new application'
    when 'application_update' then 'Your application has an update'
    when 'film_feedback' then who || ' left feedback on your film'
    when 'film_review' then who || ' reviewed your film'
    when 'film_award' then 'Your film won an award'
    when 'live_now' then who || ' is live now'
    when 'listing_contact' then who || ' got in touch about your listing'
    when 'invite_accepted' then who || ' accepted your invite'
    else 'You have a new notification'
  end, 120)
  -- An AI account always says so (Joey's rule: the AI line always stays), so a guide's reply reads "Maya (AI)".
  from (select coalesce((select left(p.display_name, 55) || case when p.is_ai then ' (AI)' else '' end
                         from public.profiles p where p.id = actor and p.deleted_at is null), 'Someone') as who) w
$$;

create or replace function private.queue_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare dest text;
begin
  if new.kind in ('reaction', 'report_outcome') then return new; end if;
  if not private.service_module_on('push_notifications') then return new; end if;
  if not coalesce((select s.push_opt_in from public.account_settings s where s.profile_id = new.profile_id), false) then return new; end if;
  if not private.is_active_member(new.profile_id) then return new; end if;
  if new.actor_id is not null and private.blocked_between(new.profile_id, new.actor_id) then return new; end if;
  -- One push for a burst: a second one of the same kind from the same person within two minutes is left out.
  if exists (select 1 from public.push_outbox o join public.notifications n on n.id = o.notification_id
             where o.profile_id = new.profile_id and n.kind = new.kind and n.actor_id is not distinct from new.actor_id
               and o.created_at > now() - interval '2 minutes') then
    return new;
  end if;
  dest := coalesce(new.link, case when new.post_id is not null then '/posts/' || new.post_id::text end, '/notifications');
  if char_length(dest) > 200 or dest !~ '^/[A-Za-z0-9/_?=&-]*$' then dest := '/notifications'; end if;
  insert into public.push_outbox (profile_id, notification_id, heading, body, link)
    values (new.profile_id, new.id, 'Indie Film Collective', private.push_text(new.kind, new.actor_id), dest);
  return new;
end $$;
drop trigger if exists queue_push on public.notifications;
create trigger queue_push after insert on public.notifications for each row execute function private.queue_push();

-- The browser needs the OneSignal App ID (a public value) to ask permission. Only while the module is on.
create or replace function public.push_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'available', private.service_module_on('push_notifications') and private.service_module_ready('push_notifications'),
    'appId', case when auth.uid() is not null and private.service_module_on('push_notifications') then
      private.public_key_value('ONESIGNAL_APP_ID') end,
    'optIn', coalesce((select s.push_opt_in from public.account_settings s where s.profile_id = auth.uid()), false))
$$;

create or replace function public.set_push_opt_in(opt_in boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in to change your notification settings.'; end if;
  if coalesce(opt_in, false) and not private.service_module_on('push_notifications') then raise exception 'Phone and browser notifications aren''t switched on yet.'; end if;
  insert into public.account_settings (profile_id, push_opt_in) values (me, coalesce(opt_in, false))
    on conflict (profile_id) do update set push_opt_in = excluded.push_opt_in;
  if not coalesce(opt_in, false) then
    update public.push_outbox set status = 'skipped' where profile_id = me and status = 'queued';
  end if;
  return coalesce(opt_in, false);
end $$;

-- The sender's side (service role only).
create or replace function public.push_claim_batch(max_rows integer default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare out jsonb := '[]'::jsonb; r record;
begin
  if not private.service_module_on('push_notifications') then return jsonb_build_object('rows', out, 'reason', 'off'); end if;
  update public.push_outbox set status = 'queued', claimed_at = null where status = 'sending' and claimed_at < now() - interval '10 minutes';
  -- Old pushes are no news any more.
  update public.push_outbox set status = 'skipped', last_error = 'Too old to send' where status = 'queued' and created_at < now() - interval '1 day';
  for r in
    select o.id, o.profile_id, o.heading, o.body, o.link from public.push_outbox o
    where o.status = 'queued' order by o.id limit least(greatest(coalesce(max_rows, 100), 0), 500)
    for update skip locked
  loop
    -- They may have turned push off or left since.
    if not coalesce((select s.push_opt_in from public.account_settings s where s.profile_id = r.profile_id), false)
       or not private.is_active_member(r.profile_id) then
      update public.push_outbox set status = 'skipped' where id = r.id;
      continue;
    end if;
    update public.push_outbox set status = 'sending', claimed_at = now(), attempts = attempts + 1 where id = r.id;
    out := out || jsonb_build_object('id', r.id, 'profileId', r.profile_id, 'heading', r.heading, 'body', r.body, 'link', r.link);
  end loop;
  return jsonb_build_object('rows', out);
end $$;

create or replace function public.push_mark(ids bigint[], outcome text, error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if outcome = 'sent' then
    update public.push_outbox set status = 'sent', sent_at = now(), last_error = null where id = any (ids) and status = 'sending';
  elsif outcome = 'retry' then
    update public.push_outbox set status = case when attempts >= 3 then 'failed' else 'queued' end, claimed_at = null, last_error = left(error, 300)
      where id = any (ids) and status = 'sending';
  else
    update public.push_outbox set status = 'failed', last_error = left(coalesce(error, 'OneSignal refused it'), 300) where id = any (ids) and status = 'sending';
  end if;
end $$;

-- Admin, Push notifications: how many members have it on, and today's numbers.
create or replace function public.push_admin_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sees this.'; end if;
  return jsonb_build_object(
    'moduleOn', private.service_module_on('push_notifications'),
    'keysSaved', private.service_module_ready('push_notifications'),
    'membersOptedIn', (select count(*) from public.account_settings s join public.profiles p on p.id = s.profile_id where s.push_opt_in and p.deleted_at is null),
    'sentToday', (select count(*) from public.push_outbox o where o.status = 'sent' and o.sent_at > now() - interval '1 day'),
    'failedToday', (select count(*) from public.push_outbox o where o.status = 'failed' and o.created_at > now() - interval '1 day'),
    'waiting', (select count(*) from public.push_outbox o where o.status in ('queued', 'sending')));
end $$;

-- Keep the outbox small: sent and skipped pushes go after 30 days.
create or replace function public.prune_push_outbox() returns integer
language sql security definer set search_path = '' as $$
  with gone as (delete from public.push_outbox where created_at < now() - interval '30 days' returning 1) select count(*)::integer from gone
$$;

revoke execute on function private.push_text(text, uuid), private.queue_push() from public, anon, authenticated;
revoke execute on function public.push_config(), public.set_push_opt_in(boolean), public.push_claim_batch(integer),
  public.push_mark(bigint[], text, text), public.push_admin_status(), public.prune_push_outbox() from public, anon;
grant execute on function public.push_config(), public.set_push_opt_in(boolean), public.push_admin_status() to authenticated;
grant execute on function public.push_config() to anon;
revoke execute on function public.push_claim_batch(integer), public.push_mark(bigint[], text, text), public.prune_push_outbox() from authenticated;
grant execute on function public.push_claim_batch(integer), public.push_mark(bigint[], text, text), public.prune_push_outbox() to service_role;
