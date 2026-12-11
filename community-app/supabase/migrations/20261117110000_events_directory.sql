-- The Events page (Joey's mockup 09, 2026-11-16; his yes to the tabs Meetups, Workshops, Screenings, Panels & Talks,
-- Challenges and The Lab, with Online as a place, and "Filmmaker+ submit events for staff approval; staff and Space
-- moderators create directly"). Until now the app kept events in the browser; this gives the page the database:
--   1. Two more kinds, Panels & Talks and Challenges (kind becomes text with a fixed list, so the paste-in can use the
--      new kinds straight away), an optional end date for events that run over several days, and an Online flag.
--   2. Hosting: moderators, the Super Admin and a Space's moderators (for their Space) publish events directly. Members
--      on the Filmmaker tier and up submit one, and it waits for staff approval, seen only by them and the team.
--   3. Staff approve or decline a submitted event, with a note. Editing a declined event sends it back for review.
--   4. Featured events: up to 5, picked by moderators and the Super Admin, audit-logged.
--   5. event_directory() returns every event the caller may see with its counts and their own RSVP. Lab events show to
--      everyone (as the Lab itself does) but come marked locked for members outside the Lab, so the page shows a lock.
-- Rollback: supabase/rollbacks/20261117110000_events_directory.down.sql

-- 1. Kinds, end date, online -------------------------------------------------------------------------------------------

alter table public.events alter column kind type text using kind::text;
alter table public.events add constraint events_kind_check
  check (kind in ('workshop', 'screening', 'meetup', 'rough_cuts', 'panel', 'challenge'));
alter table public.events
  add column ends_at timestamptz,
  add column online boolean not null default false,
  add column approval text not null default 'approved' check (approval in ('approved', 'pending', 'declined')),
  add column approval_note text not null default '' check (char_length(approval_note) <= 300);
alter table public.events add constraint events_ends_after_start check (ends_at is null or ends_at >= starts_at);
update public.events set online = true where location ~* '(^|\W)(online|zoom|virtual|livestream|live stream)(\W|$)';

-- A submitted event is seen only by whoever submitted it and the team until it's approved.
create policy "submitted events wait for approval" on public.events as restrictive for select
  using (approval = 'approved' or created_by = auth.uid() or private.can_moderate() or (space_id is not null and private.can_moderate_space(space_id)));

-- 2. Hosting ----------------------------------------------------------------------------------------------------------------

create function private.event_kind_key(k text) returns text
language sql immutable set search_path = '' as $$
  select case lower(btrim(coalesce(k, '')))
    when 'workshop' then 'workshop' when 'screening' then 'screening' when 'meetup' then 'meetup'
    when 'rough cuts' then 'rough_cuts' when 'rough_cuts' then 'rough_cuts'
    when 'panel' then 'panel' when 'panels & talks' then 'panel' when 'challenge' then 'challenge' else null end
$$;

create function private.check_event_input(d jsonb) returns void
language plpgsql stable set search_path = '' as $$
declare s timestamptz; e timestamptz;
begin
  if char_length(btrim(coalesce(d->>'title', ''))) not between 3 and 100 then raise exception 'Event titles need 3 to 100 characters.'; end if;
  if private.event_kind_key(d->>'kind') is null then raise exception 'Choose what kind of event it is.'; end if;
  begin s := (d->>'startsAt')::timestamptz; exception when others then s := null; end;
  if s is null then raise exception 'Choose a date and start time.'; end if;
  if nullif(d->>'endsAt', '') is not null then
    begin e := (d->>'endsAt')::timestamptz; exception when others then e := null; end;
    if e is null or e < s then raise exception 'The end date has to be after the start.'; end if;
  end if;
  if char_length(btrim(coalesce(d->>'location', ''))) not between 2 and 100 then raise exception 'Add where it happens (or “Online”).'; end if;
  if char_length(btrim(coalesce(d->>'summary', ''))) not between 10 and 200 then raise exception 'Summaries need 10 to 200 characters.'; end if;
  if char_length(coalesce(d->>'description', '')) > 6000 then raise exception 'Keep the description shorter.'; end if;
  if coalesce(d->>'status', 'scheduled') not in ('scheduled', 'postponed', 'cancelled') then raise exception 'Choose a status from the list.'; end if;
  if nullif(d->>'spaceId', '') is not null and not exists (select 1 from public.spaces x where x.id::text = d->>'spaceId') then
    raise exception 'Choose a Space from the list.';
  end if;
end $$;

-- 'direct' (publishes straight away), 'submit' (waits for approval) or 'none'. A Space's moderators publish in their Space.
create function private.event_host_mode(space uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null then 'none'
    when private.can_moderate() then 'direct'
    when space is not null and private.can_moderate_space(space) then 'direct'
    when private.meets_tier('filmmaker') then 'submit'
    else 'none' end
$$;

-- For the page: Create an Event, Submit an Event, or the membership note.
-- 'space' is a Space moderator without wider rights: they publish in the Spaces they moderate (and, with the Filmmaker
-- membership, submit anywhere else).
create function public.my_event_host_mode() returns text
language sql stable security definer set search_path = '' as $$
  select case when private.event_host_mode(null) = 'direct' then 'direct'
    when exists (select 1 from public.space_moderators m where m.profile_id = auth.uid()) then 'space'
    else private.event_host_mode(null) end
$$;

-- The Spaces a submitted (not team-published) event may go in: ones the member can take part in.
create function private.check_event_space(space uuid, mode text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if space is not null and mode = 'submit' and not private.can_participate_in_space(space) then
    raise exception 'Choose a Space you belong to.';
  end if;
end $$;

create function public.create_event(d jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  space uuid := nullif(d->>'spaceId', '')::uuid;
  mode text;
  new_id uuid;
  appr text;
begin
  if auth.uid() is null then raise exception 'Sign in to host an event.'; end if;
  mode := private.event_host_mode(space);
  if mode = 'none' then raise exception 'Hosting events comes with the Filmmaker membership and up.'; end if;
  perform private.check_event_input(d);
  perform private.check_event_space(space, mode);
  appr := case when mode = 'direct' then 'approved' else 'pending' end;
  insert into public.events (title, kind, starts_at, ends_at, location, online, space_id, summary, description, status, approval, created_by)
  values (btrim(d->>'title'), private.event_kind_key(d->>'kind'), (d->>'startsAt')::timestamptz, nullif(d->>'endsAt', '')::timestamptz,
    btrim(d->>'location'), coalesce((d->>'online')::boolean, false), space, btrim(d->>'summary'), coalesce(d->>'description', ''),
    coalesce(d->>'status', 'scheduled')::public.event_status, appr, auth.uid())
  returning events.id into new_id;
  -- The events audit trigger logs the new event.
  return jsonb_build_object('id', new_id, 'approval', appr);
end $$;

-- Whoever may manage the event edits it; the member who submitted it can too. When someone who can't publish edits an
-- event (approved or declined), it goes back to the team for review.
create function public.save_event(event uuid, d jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.events; space uuid := nullif(d->>'spaceId', '')::uuid; next_approval text; publisher boolean;
begin
  select * into e from public.events x where x.id = save_event.event and x.trashed_at is null;
  if e.id is null then raise exception 'That event isn''t here.'; end if;
  if not (private.can_manage_event(e.id) or e.created_by = auth.uid()) then raise exception 'Only the event''s host or the team can edit it.'; end if;
  perform private.check_event_input(d);
  if space is distinct from e.space_id and space is not null and private.event_host_mode(space) = 'none' then
    raise exception 'Choose a Space you can post events in.';
  end if;
  if space is distinct from e.space_id then perform private.check_event_space(space, private.event_host_mode(space)); end if;
  -- Publishers: the team, or a moderator of both the event's Space and the Space it's moving to.
  publisher := private.can_moderate() or (e.space_id is not null and private.can_moderate_space(e.space_id)
    and (space is null or private.can_moderate_space(space)));
  next_approval := case when publisher then e.approval when e.approval in ('approved', 'declined') then 'pending' else e.approval end;
  update public.events set title = btrim(d->>'title'), kind = private.event_kind_key(d->>'kind'), starts_at = (d->>'startsAt')::timestamptz,
    ends_at = nullif(d->>'endsAt', '')::timestamptz, location = btrim(d->>'location'), online = coalesce((d->>'online')::boolean, false),
    space_id = space, summary = btrim(d->>'summary'), description = coalesce(d->>'description', ''),
    status = coalesce(d->>'status', 'scheduled')::public.event_status, approval = next_approval, updated_at = now()
  where id = e.id;
  return jsonb_build_object('id', e.id, 'approval', next_approval);
end $$;

-- 3. Approval ---------------------------------------------------------------------------------------------------------------

create function public.review_event(event uuid, approve boolean, note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  if not private.can_moderate() then raise exception 'Only the team can approve events.'; end if;
  select * into e from public.events x where x.id = review_event.event and x.trashed_at is null;
  if e.id is null then raise exception 'That event isn''t here.'; end if;
  if char_length(coalesce(note, '')) > 300 then raise exception 'Keep the note to 300 characters.'; end if;
  update public.events set approval = case when approve then 'approved' else 'declined' end, approval_note = btrim(coalesce(note, '')), updated_at = now()
  where id = e.id;
  if not approve then delete from public.event_features f where f.event_id = e.id; end if;
  perform private.write_audit('event', case when approve then 'Approved the event ' else 'Declined the event ' end || e.title, nullif(btrim(coalesce(note, '')), ''));
end $$;

-- 4. Featured events ------------------------------------------------------------------------------------------------------

create table public.event_features (
  event_id uuid primary key references public.events (id) on delete cascade,
  rank smallint not null check (rank between 1 and 5),
  picked_by uuid references public.profiles (id) on delete set null,
  picked_at timestamptz not null default now()
);
alter table public.event_features enable row level security;
create policy "everyone sees featured events" on public.event_features for select using (true);
grant select on public.event_features to anon, authenticated;
grant select, insert, update, delete on public.event_features to service_role;

create function public.save_featured_events(events uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare picked uuid[] := coalesce((select array_agg(x order by ord) from (
  select distinct on (x) x, ord from unnest(coalesce(save_featured_events.events, '{}')) with ordinality as u (x, ord) order by x, ord) d), '{}');
begin
  if not private.can_moderate() then raise exception 'Only the team can pick featured events.'; end if;
  if cardinality(picked) > 5 then raise exception 'Feature up to 5 events.'; end if;
  if exists (select 1 from unnest(picked) x where not exists (
    select 1 from public.events e where e.id = x and e.trashed_at is null and e.approval = 'approved')) then
    raise exception 'Only published events can be featured.';
  end if;
  delete from public.event_features where true;
  insert into public.event_features (event_id, rank, picked_by)
    select x, ord::smallint, auth.uid() from unnest(picked) with ordinality as u (x, ord);
  perform private.write_audit('event', 'Changed featured events', cardinality(picked) || ' featured');
end $$;

-- 5. The directory ----------------------------------------------------------------------------------------------------------

-- RSVP counts for the cards, the same for everyone (visitors can't read the RSVP table itself).
create function private.event_rsvp_count(event uuid, wanted text) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.event_rsvps r where r.event_id = event_rsvp_count.event and r.status::text = event_rsvp_count.wanted
$$;

-- Lab events show to everyone, locked for members outside the Lab (Joey, 2026-11-16).
create function private.event_locked(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select space is not null and exists (select 1 from public.spaces s where s.id = space and s.kind = 'lab')
    and not (private.can_participate_in_space(space) or private.can_moderate())
$$;

-- One row per event the caller may see (the events table's own rules apply: this runs as the caller). Events that ended
-- more than 30 days ago are left out unless asked for (since). A locked Lab event keeps its description to the Lab.
create function public.event_directory(since timestamptz default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'title', e.title, 'kind', e.kind, 'startsAt', e.starts_at, 'endsAt', e.ends_at, 'location', e.location,
    'online', e.online, 'spaceId', e.space_id, 'lab', coalesce(s.kind = 'lab', false), 'locked', private.event_locked(e.space_id),
    'summary', e.summary, 'description', case when private.event_locked(e.space_id) then '' else e.description end,
    'banner', e.banner, 'image', e.image, 'status', e.status, 'createdBy', e.created_by, 'showAvatar', e.show_avatar, 'isDemo', e.is_demo,
    'approval', e.approval, 'approvalNote', case when e.created_by = auth.uid() or private.can_moderate() then e.approval_note else '' end,
    'featuredRank', f.rank, 'capacity', e.capacity, 'registrationRequired', e.registration_required,
    'going', private.event_rsvp_count(e.id, 'going'),
    'interested', private.event_rsvp_count(e.id, 'interested'),
    'myRsvp', (select r.status from public.event_rsvps r where r.event_id = e.id and r.profile_id = auth.uid())
  ) order by e.starts_at), '[]')
  from public.events e
  left join public.event_features f on f.event_id = e.id
  left join public.spaces s on s.id = e.space_id
  where e.trashed_at is null and coalesce(e.ends_at, e.starts_at) >= coalesce(event_directory.since, now() - interval '30 days')
$$;

-- 6. Approval and the Lab, everywhere ---------------------------------------------------------------------------------

-- Only the team (and functions that check it) changes approval. Anyone else who edits an approved event straight in the
-- table sends it back for review, unless they moderate its Space. Runs as the caller, like keep_demo_flag.
create function private.guard_event_approval() returns trigger
language plpgsql set search_path = '' as $$
begin
  if private.from_app_user() and not private.can_moderate() then
    if new.approval is distinct from old.approval or new.approval_note is distinct from old.approval_note then
      raise exception 'Only the team can approve events.';
    end if;
    if old.approval = 'approved'
      and not (old.space_id is not null and private.can_moderate_space(old.space_id)
               and (new.space_id is null or private.can_moderate_space(new.space_id)))
      and (new.title, new.summary, new.description, new.location, new.starts_at, new.ends_at, new.kind, new.space_id)
          is distinct from (old.title, old.summary, old.description, old.location, old.starts_at, old.ends_at, old.kind, old.space_id) then
      new.approval := 'pending';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_event_approval on public.events;
create trigger guard_event_approval before update on public.events for each row execute function private.guard_event_approval();

-- A challenge's own events, for the rule below (sees every challenge, whatever the module switch).
create function private.is_challenge_event(event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.challenges c where event in (c.kickoff_event_id, c.screening_event_id))
$$;
create policy "challenge events follow the Challenges module" on public.events as restrictive for select
  using (private.challenges_on() or private.is_super_admin() or not private.is_challenge_event(id));

-- RSVPs only for published events, and Lab events only for the Lab.
create or replace function private.check_rsvp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.events; taken int;
begin
  select * into e from public.events x where x.id = new.event_id;
  if e.trashed_at is not null or e.status = 'cancelled' or e.approval <> 'approved' then raise exception 'This event isn''t taking RSVPs.'; end if;
  if pg_trigger_depth() = 1 and private.event_locked(e.space_id) then raise exception 'This event is for Lab members.'; end if;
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

-- The weekly digest lists only published events (and demo events only while Demo content is on).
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
        and e.approval = 'approved' and (not e.is_demo or private.demo_on())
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

-- Counts: only published events.
create or replace function public.community_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  with people as (
    select p.location from public.profiles p where p.deleted_at is null and p.trashed_at is null
      and (not coalesce(p.is_ai, false) or p.is_demo) and (not p.is_demo or private.demo_counts())
  ), places as (select l.state, l.country from people, lateral private.location_place(people.location) l)
  select jsonb_build_object(
    'members', (select count(*) from people),
    'projects', (select count(*) from public.projects x where x.trashed_at is null and (not x.is_demo or private.demo_counts())),
    'upcomingEvents', (select count(*) from public.events e where e.trashed_at is null and e.status = 'scheduled' and e.approval = 'approved' and e.starts_at >= now() and (not e.is_demo or private.demo_counts())),
    'events', (select count(*) from public.events e where e.trashed_at is null and e.status <> 'cancelled' and e.approval = 'approved' and (not e.is_demo or private.demo_counts())),
    'states', (select count(distinct state) from places),
    'countries', (select count(distinct country) from places),
    'statsMin', (select s.stats_min from public.directory_settings s where s.id)
  )
$$;

-- Challenges ---------------------------------------------------------------------------------------------------------------
-- A challenge's kickoff and screening are Challenge events, so they show under the Events page's Challenges tab.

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
      values (t || ': kickoff', 'challenge', c.kickoff_at, btrim(c.kickoff_location), private.challenges_space(),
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
      values (t || (case when script then ': winner announced' else ': screening' end), 'challenge', c.screening_at, btrim(c.screening_location), private.challenges_space(),
        left((case when script then 'The winning script of ' || t || ' is announced.' else 'The entries and winners of ' || t || ' on the big screen.' end), 200),
        coalesce(auth.uid(), c.created_by), c.is_demo)
      returning id into s;
  end if;
  update public.challenges set kickoff_event_id = k, screening_event_id = s where id = c.id;
end $$;
update public.events e set kind = 'challenge'
  where e.id in (select c.kickoff_event_id from public.challenges c union select c.screening_event_id from public.challenges c);

-- Grants --------------------------------------------------------------------------------------------------------------------

revoke execute on function public.my_event_host_mode(), public.create_event(jsonb), public.save_event(uuid, jsonb), public.review_event(uuid, boolean, text),
  public.save_featured_events(uuid[]), public.event_directory(timestamptz) from public, anon;
grant execute on function public.my_event_host_mode(), public.create_event(jsonb), public.save_event(uuid, jsonb), public.review_event(uuid, boolean, text),
  public.save_featured_events(uuid[]), public.event_directory(timestamptz) to authenticated;
grant execute on function public.event_directory(timestamptz) to anon;
revoke execute on function private.check_event_input(jsonb), private.event_host_mode(uuid) from public, anon;
grant execute on function private.event_host_mode(uuid) to authenticated;
grant execute on function private.event_kind_key(text) to authenticated, anon;
grant execute on function private.event_locked(uuid), private.is_challenge_event(uuid), private.event_rsvp_count(uuid, text), private.check_event_space(uuid, text) to anon, authenticated;
