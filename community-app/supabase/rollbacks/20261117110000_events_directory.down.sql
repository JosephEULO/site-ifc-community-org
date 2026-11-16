-- Undo 20261117110000_events_directory. Events stay; Panels & Talks and Challenges become Meetups, and end dates, the
-- Online flag, approval (submitted events are deleted), featured picks and the directory go.
drop function public.event_directory();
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
