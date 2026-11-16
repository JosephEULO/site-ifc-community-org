-- Undo 20261117110000_events_directory. Events stay; Panels & Talks and Challenges become Meetups, and end dates, the
-- Online flag, approval (submitted events are deleted), featured picks and the directory go.
-- RSVPs, the weekly digest and the counts go back to their earlier versions (before approval and the Lab lock).
create or replace function private.check_rsvp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.events; taken int;
begin
  select * into e from public.events x where x.id = new.event_id;
  if e.trashed_at is not null or e.status = 'cancelled' then raise exception 'This event isn''t taking RSVPs.'; end if;
  if e.starts_at < now() - interval '12 hours' then raise exception 'This event has already happened.'; end if;
  if e.registration_required and new.status = 'interested' then raise exception 'This workshop needs a sign-up, not an "interested".'; end if;
  -- Asking for the waitlist means asking to go; a full event puts you on it below.
  if new.status = 'waitlist' and (tg_op = 'INSERT' or old.status <> 'waitlist') then new.status := 'going'; end if;
  -- Closing stops new sign-ups, not the waitlist moving up (which runs inside another trigger).
  if pg_trigger_depth() = 1 and e.registration_closes_at is not null and e.registration_closes_at < now()
    and (tg_op = 'INSERT' or old.status not in ('going', 'waitlist')) and new.status = 'going' then
    raise exception 'Sign-ups for this workshop have closed.';
  end if;
  if new.status = 'going' and e.capacity is not null and (tg_op = 'INSERT' or old.status <> 'going') then
    select count(*) into taken from public.event_rsvps r where r.event_id = new.event_id and r.status = 'going';
    if taken >= e.capacity then new.status := 'waitlist'; end if;
  end if;
  -- Place in line is the moment of asking (clock time, so two asks in one transaction still keep their order).
  new.created_at := case when tg_op = 'UPDATE' and old.status = new.status then old.created_at else clock_timestamp() end;
  new.updated_at := now();
  return new;
end $$;
create or replace function public.queue_weekly_digest() returns int
language plpgsql security definer set search_path = '' as $$
declare week date := date_trunc('week', now())::date; n int := 0; r record; top jsonb; upcoming jsonb;
begin
  if exists (select 1 from public.digest_runs d where d.week_of = week) then return 0; end if;
  for r in
    select p.id, p.display_name from public.profiles p join public.account_settings s on s.profile_id = p.id
    where s.email_digest = 'weekly' and p.deleted_at is null and not private.is_trashed_profile(p.id) and not private.is_ai_account(p.id)
  loop
    -- Only posts and events that member could see: public or members-only posts, and Spaces they belong to.
    select coalesce(jsonb_agg(x), '[]') into top from (
      select po.id, left(regexp_replace(po.body, '\s+', ' ', 'g'), 140) excerpt,
        (select count(*) from public.reactions re where re.post_id = po.id) + (select count(*) from public.comments c where c.post_id = po.id) score
      from public.posts po
      where po.created_at > now() - interval '7 days' and po.hidden_at is null and po.trashed_at is null and po.author_id <> r.id
        and not private.is_trashed_profile(po.author_id)
        and (po.visibility in ('public', 'members') and (po.space_id is null or private.space_visibility_of(po.space_id) in ('public', 'members'))
             or (po.space_id is not null and exists (select 1 from public.space_members m where m.space_id = po.space_id and m.profile_id = r.id)
                 and private.space_visibility_of(po.space_id) is not null))
      order by score desc, po.created_at desc limit 5) x;
    select coalesce(jsonb_agg(x), '[]') into upcoming from (
      select e.id, e.title, e.starts_at "startsAt", e.location from public.events e
      where e.starts_at between now() and now() + interval '14 days' and e.trashed_at is null and e.status = 'scheduled'
        and (e.space_id is null or private.space_visibility_of(e.space_id) in ('public', 'members')
             or exists (select 1 from public.space_members m where m.space_id = e.space_id and m.profile_id = r.id))
      order by e.starts_at limit 5) x;
    if jsonb_array_length(top) + jsonb_array_length(upcoming) = 0 then continue; end if;
    insert into public.email_outbox (template, profile_id, data)
      values ('weekly_digest', r.id, jsonb_build_object('firstName', split_part(r.display_name, ' ', 1), 'posts', top, 'events', upcoming, 'weekOf', week));
    n := n + 1;
  end loop;
  insert into public.digest_runs (week_of, queued) values (week, n);
  return n;
end $$;
create or replace function public.community_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  with people as (
    select p.location from public.profiles p where p.deleted_at is null and p.trashed_at is null
      and (not coalesce(p.is_ai, false) or p.is_demo) and (not p.is_demo or private.demo_counts())
  ), places as (select l.state, l.country from people, lateral private.location_place(people.location) l)
  select jsonb_build_object(
    'members', (select count(*) from people),
    'projects', (select count(*) from public.projects x where x.trashed_at is null and (not x.is_demo or private.demo_counts())),
    'upcomingEvents', (select count(*) from public.events e where e.trashed_at is null and e.status = 'scheduled' and e.starts_at >= now() and (not e.is_demo or private.demo_counts())),
    'events', (select count(*) from public.events e where e.trashed_at is null and e.status <> 'cancelled' and (not e.is_demo or private.demo_counts())),
    'states', (select count(distinct state) from places),
    'countries', (select count(distinct country) from places),
    'statsMin', (select s.stats_min from public.directory_settings s where s.id)
  )
$$;
drop policy if exists "challenge events follow the Challenges module" on public.events;
drop function private.is_challenge_event(uuid);
drop trigger guard_event_approval on public.events;
drop function private.guard_event_approval();
drop function public.event_directory(timestamptz);
drop function private.event_locked(uuid);
drop function private.event_rsvp_count(uuid, text);
drop function private.check_event_space(uuid, text);
drop function public.save_featured_events(uuid[]);
drop table public.event_features;
drop function public.review_event(uuid, boolean, text);
drop function public.save_event(uuid, jsonb);
drop function public.create_event(jsonb);
drop function public.my_event_host_mode();
drop function private.event_host_mode(uuid);
drop function private.check_event_input(jsonb);
drop function private.event_kind_key(text);
drop policy "submitted events wait for approval" on public.events;
delete from public.events where approval <> 'approved';
alter table public.events drop constraint events_ends_after_start;
alter table public.events drop column approval_note, drop column approval, drop column online, drop column ends_at;
-- Challenge kickoffs go back to meetups and their screenings to screenings, as the Challenges module made them.
create or replace function private.sync_challenge_events(challenge uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.challenges; script boolean; k uuid; s uuid; t text;
begin
  select * into c from public.challenges x where x.id = challenge;
  if c.id is null then return; end if;
  script := c.kind = 'script_to_screen';
  t := left(btrim(c.title), 70);
  if not c.published then
    delete from public.events e where e.id in (c.kickoff_event_id, c.screening_event_id);
    update public.challenges set kickoff_event_id = null, screening_event_id = null where id = c.id;
    return;
  end if;
  k := c.kickoff_event_id;
  if k is not null and exists (select 1 from public.events e where e.id = k) then
    update public.events set title = t || ': kickoff', starts_at = c.kickoff_at, location = btrim(c.kickoff_location),
      summary = left('Kickoff for the ' || t || (case when script then ' script challenge.' else ' film challenge.' end) || ' The brief and the rules are on the Challenges page.', 200),
      updated_at = now() where id = k;
  else
    insert into public.events (title, kind, starts_at, location, space_id, summary, created_by, is_demo)
      values (t || ': kickoff', 'meetup', c.kickoff_at, btrim(c.kickoff_location), private.challenges_space(),
        left('Kickoff for the ' || t || (case when script then ' script challenge.' else ' film challenge.' end) || ' The brief and the rules are on the Challenges page.', 200),
        coalesce(auth.uid(), c.created_by), c.is_demo)
      returning id into k;
  end if;
  s := c.screening_event_id;
  if c.screening_at is null then
    if s is not null then delete from public.events e where e.id = s; end if;
    s := null;
  elsif s is not null and exists (select 1 from public.events e where e.id = s) then
    update public.events set title = t || (case when script then ': winner announced' else ': screening' end), starts_at = c.screening_at,
      location = btrim(c.screening_location),
      summary = left((case when script then 'The winning script of ' || t || ' is announced.' else 'The entries and winners of ' || t || ' on the big screen.' end), 200),
      updated_at = now() where id = s;
  else
    insert into public.events (title, kind, starts_at, location, space_id, summary, created_by, is_demo)
      values (t || (case when script then ': winner announced' else ': screening' end), 'screening', c.screening_at, btrim(c.screening_location), private.challenges_space(),
        left((case when script then 'The winning script of ' || t || ' is announced.' else 'The entries and winners of ' || t || ' on the big screen.' end), 200),
        coalesce(auth.uid(), c.created_by), c.is_demo)
      returning id into s;
  end if;
  update public.challenges set kickoff_event_id = k, screening_event_id = s where id = c.id;
end $$;
update public.events e set kind = 'screening' where e.id in (select c.screening_event_id from public.challenges c);
update public.events set kind = 'meetup' where kind in ('panel', 'challenge');
alter table public.events drop constraint events_kind_check;
alter table public.events alter column kind type public.event_kind using kind::public.event_kind;
