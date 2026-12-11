-- Challenges module (Joey's spec, 2026-11-16). Film challenges run weekly, monthly or as a festival; Script to Screen is
-- a yearly, script-only challenge whose winning script gets produced.
--   1. Each challenge has a kickoff, a production (or writing) period, a submission deadline and, if it has one, a
--      screening. Publishing a challenge creates its kickoff and screening in Events, and keeps them in step with it.
--   2. Members enter between the kickoff and the deadline: a film link, or for Script to Screen a script (PDF, in the
--      private challenge-scripts bucket). One entry per member per challenge; they can change or withdraw it until the
--      deadline.
--   3. After the deadline the entries show in a gallery to signed-in members. Scripts stay private: only their writer
--      and the team can open the PDF; members see the title and logline.
--   4. The team (moderators and the Super Admin) creates challenges, picks winners and publishes the results; winners
--      show to everyone once results are published. There is no public voting.
-- A switchable module (Admin, Modules), starting on. Switching it off hides it from members and visitors without
-- deleting anything; the Super Admin still sees it. The older Challenges (Projects marked "Challenge") are left as they are.
-- Demo challenges (is_demo) follow the Demo content switch and go with remove_demo_content().
-- Rollback: supabase/rollbacks/20261117100000_challenges.down.sql

insert into public.community_modules (id, enabled) values ('challenges', true) on conflict (id) do nothing;

-- The audit log names what each entry is about. Rebuilt from the kinds already allowed, so it keeps whatever other
-- modules have added.
do $$
declare kinds text[]; def text;
begin
  select pg_get_constraintdef(c.oid) into def from pg_constraint c where c.conname = 'audit_log_target_kind_check' and c.conrelid = 'public.audit_log'::regclass;
  -- The check reads either IN ('a', 'b') or = ANY ('{a,b}'::text[]), depending on who last wrote it.
  select array_agg(distinct k order by k) into kinds from (
    select (regexp_matches(coalesce(def, ''), '''([a-z_]+)''::text', 'g'))[1] k
    union select btrim(unnest(string_to_array((regexp_match(coalesce(def, ''), '''\{([^}]*)\}'''))[1], ',')))
    union select unnest(array['challenge', 'challenge_entry'])
  ) x where k ~ '^[a-z_]+$';
  alter table public.audit_log drop constraint if exists audit_log_target_kind_check;
  execute format('alter table public.audit_log add constraint audit_log_target_kind_check check (target_kind = any (%L::text[]))', kinds);
end $$;

create or replace function private.challenges_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.community_modules m where m.id = 'challenges'), false)
$$;
create or replace function private.challenges_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin() or (private.challenges_on() and private.can_moderate())
$$;

create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 90),
  title text not null check (char_length(btrim(title)) between 3 and 90),
  kind text not null check (kind in ('weekly', 'monthly', 'festival', 'script_to_screen')),
  summary text not null check (char_length(btrim(summary)) between 10 and 300),
  brief text not null default '' check (char_length(brief) <= 6000),
  rules text not null default '' check (char_length(rules) <= 4000),
  prize text not null default '' check (char_length(prize) <= 500),
  kickoff_at timestamptz not null,
  production_starts_at timestamptz not null,
  production_ends_at timestamptz not null,
  deadline_at timestamptz not null,
  screening_at timestamptz,
  kickoff_location text not null default 'Online' check (char_length(btrim(kickoff_location)) between 2 and 100),
  screening_location text not null default 'Online' check (char_length(btrim(screening_location)) between 2 and 100),
  kickoff_event_id uuid references public.events (id) on delete set null,
  screening_event_id uuid references public.events (id) on delete set null,
  published boolean not null default true,
  results_published boolean not null default false,
  is_demo boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kickoff_at <= production_starts_at and production_starts_at < production_ends_at and production_ends_at <= deadline_at),
  check (screening_at is null or screening_at >= deadline_at)
);
create index if not exists challenges_by_deadline on public.challenges (deadline_at desc);
alter table public.challenges enable row level security;
drop policy if exists "published challenges follow the module" on public.challenges;
create policy "published challenges follow the module" on public.challenges for select
  using (private.is_super_admin() or (private.challenges_on() and (published or private.challenges_staff())));
drop policy if exists "demo rows only while demo content is on" on public.challenges;
create policy "demo rows only while demo content is on" on public.challenges as restrictive for select using (not is_demo or private.demo_on());
drop trigger if exists keep_demo_flag on public.challenges;
create trigger keep_demo_flag before insert or update on public.challenges for each row execute function private.keep_demo_flag();
grant select on public.challenges to anon, authenticated;
grant select, insert, update, delete on public.challenges to service_role;

-- Entries are read through challenge_entries_for(), which keeps scripts and unpublished awards private.
create table if not exists public.challenge_entries (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  entrant_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  logline text not null default '' check (char_length(logline) <= 300),
  credits text not null default '' check (char_length(credits) <= 500),
  film_url text not null default '' check (film_url = '' or (film_url ~ '^https://[^\s]+$' and char_length(film_url) <= 500)),
  script_path text not null default '' check (char_length(script_path) <= 300),
  script_name text not null default '' check (char_length(script_name) <= 160),
  rights_confirmed boolean not null check (rights_confirmed),
  award text not null default '' check (char_length(award) <= 60),
  placement int check (placement is null or placement between 1 and 10),
  hidden boolean not null default false,
  hidden_reason text not null default '' check (char_length(hidden_reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (film_url <> '' or script_path <> ''),
  unique (challenge_id, entrant_id)
);
create index if not exists challenge_entries_by_challenge on public.challenge_entries (challenge_id, created_at);
create index if not exists challenge_entries_by_entrant on public.challenge_entries (entrant_id);
alter table public.challenge_entries enable row level security;
grant select, insert, update, delete on public.challenge_entries to service_role;

-- Scripts for Script to Screen: private PDFs at <challenge id>/<member id>/<file>.pdf.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('challenge-scripts', 'challenge-scripts', false, 10485760, array['application/pdf']) on conflict (id) do nothing;
create or replace function private.can_upload_challenge_script(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and private.is_active_member(auth.uid()) and not private.is_ai_account(auth.uid())
    and split_part(path, '/', 2) = auth.uid()::text
    and exists (select 1 from public.challenges c where c.id::text = split_part(path, '/', 1) and c.kind = 'script_to_screen'
      and c.published and private.challenges_on() and now() between c.kickoff_at and c.deadline_at)
$$;
create or replace function private.can_read_challenge_script(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(path, '/', 2) = auth.uid()::text or private.challenges_staff()
$$;
drop policy if exists "members upload their own challenge script" on storage.objects;
create policy "members upload their own challenge script" on storage.objects for insert to authenticated
  with check (bucket_id = 'challenge-scripts' and private.can_upload_challenge_script(name));
drop policy if exists "writers and the team read challenge scripts" on storage.objects;
create policy "writers and the team read challenge scripts" on storage.objects for select to authenticated
  using (bucket_id = 'challenge-scripts' and private.can_read_challenge_script(name));

-- The Collective's Film Challenges Space, if there is a real one, holds the linked events.
create or replace function private.challenges_space() returns uuid
language sql stable security definer set search_path = '' as $$
  select s.id from public.spaces s where s.slug = 'film-challenges' and not s.is_demo limit 1
$$;

-- Keeps a challenge's kickoff and screening in Events in step with it: there while it's published, gone when it isn't.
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
revoke execute on function private.sync_challenge_events(uuid) from public, anon, authenticated;

-- Creates (challenge is null) or edits a challenge. d holds title, kind, summary, brief, rules, prize, kickoffAt,
-- productionStartsAt, productionEndsAt, deadlineAt, screeningAt, kickoffLocation, screeningLocation and published.
create or replace function public.save_challenge(challenge uuid, d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare id_out uuid; base text; candidate text; n int := 1; problems text[] := '{}';
  t text := btrim(coalesce(d->>'title', '')); k text := coalesce(d->>'kind', ''); su text := btrim(coalesce(d->>'summary', ''));
  ko timestamptz; ps timestamptz; pe timestamptz; dl timestamptz; sc timestamptz;
begin
  if not private.challenges_staff() then raise exception 'Only the team can create or change challenges.'; end if;
  begin
    ko := (d->>'kickoffAt')::timestamptz; ps := coalesce((d->>'productionStartsAt')::timestamptz, ko); pe := (d->>'productionEndsAt')::timestamptz;
    dl := coalesce((d->>'deadlineAt')::timestamptz, pe); sc := nullif(d->>'screeningAt', '')::timestamptz;
  exception when others then raise exception 'Check the dates and times.';
  end;
  if char_length(t) not between 3 and 90 then problems := problems || 'Give the challenge a title of 3 to 90 characters.'::text; end if;
  if k not in ('weekly', 'monthly', 'festival', 'script_to_screen') then problems := problems || 'Choose weekly, monthly, festival or Script to Screen.'::text; end if;
  if char_length(su) not between 10 and 300 then problems := problems || 'Write a short summary of 10 to 300 characters.'::text; end if;
  if ko is null or pe is null or dl is null then problems := problems || 'Set the kickoff, the end of the production period and the deadline.'::text;
  elsif not (ko <= ps and ps < pe and pe <= dl) then problems := problems || 'The kickoff comes first, then the production period, then the deadline.'::text;
  elsif sc is not null and sc < dl then problems := problems || 'The screening comes after the deadline.'::text;
  end if;
  if cardinality(problems) > 0 then raise exception '%', array_to_string(problems, ' '); end if;
  if challenge is null then
    base := coalesce(nullif(left(trim(both '-' from regexp_replace(lower(t), '[^a-z0-9]+', '-', 'g')), 80), ''), 'challenge');
    candidate := base;
    while exists (select 1 from public.challenges c where c.slug = candidate) loop n := n + 1; candidate := base || '-' || n; end loop;
    insert into public.challenges (slug, title, kind, summary, brief, rules, prize, kickoff_at, production_starts_at, production_ends_at, deadline_at,
        screening_at, kickoff_location, screening_location, published, created_by)
      values (candidate, t, k, su, btrim(coalesce(d->>'brief', '')), btrim(coalesce(d->>'rules', '')), btrim(coalesce(d->>'prize', '')), ko, ps, pe, dl, sc,
        coalesce(nullif(btrim(d->>'kickoffLocation'), ''), 'Online'), coalesce(nullif(btrim(d->>'screeningLocation'), ''), 'Online'),
        coalesce((d->>'published')::boolean, true), auth.uid())
      returning challenges.id into id_out;
    perform private.write_audit_about('site', 'Created the challenge ' || t, 'challenge', id_out::text);
  else
    update public.challenges set title = t, kind = k, summary = su, brief = btrim(coalesce(d->>'brief', '')), rules = btrim(coalesce(d->>'rules', '')),
        prize = btrim(coalesce(d->>'prize', '')), kickoff_at = ko, production_starts_at = ps, production_ends_at = pe, deadline_at = dl, screening_at = sc,
        kickoff_location = coalesce(nullif(btrim(d->>'kickoffLocation'), ''), 'Online'), screening_location = coalesce(nullif(btrim(d->>'screeningLocation'), ''), 'Online'),
        published = coalesce((d->>'published')::boolean, true), updated_at = now()
      where challenges.id = challenge returning challenges.id into id_out;
    if id_out is null then raise exception 'That challenge isn''t here.'; end if;
    perform private.write_audit_about('site', 'Edited the challenge ' || t, 'challenge', id_out::text);
  end if;
  perform private.sync_challenge_events(id_out);
  return id_out;
end $$;

-- Removes a challenge with its entries and its two events.
create or replace function public.delete_challenge(challenge uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.challenges;
begin
  if not private.challenges_staff() then raise exception 'Only the team can remove challenges.'; end if;
  select * into c from public.challenges x where x.id = challenge;
  if c.id is null then raise exception 'That challenge isn''t here.'; end if;
  delete from public.events e where e.id in (c.kickoff_event_id, c.screening_event_id);
  delete from public.challenges where id = c.id;
  perform private.write_audit_about('site', 'Removed the challenge ' || c.title, 'challenge', c.id::text);
end $$;

-- A member enters, or changes their entry, between the kickoff and the deadline. d holds title, logline, credits,
-- filmUrl (film challenges), scriptPath and scriptName (Script to Screen), and rightsConfirmed.
create or replace function public.submit_challenge_entry(challenge uuid, d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.challenges; id_out uuid; t text := btrim(coalesce(d->>'title', '')); url text := btrim(coalesce(d->>'filmUrl', ''));
  path text := btrim(coalesce(d->>'scriptPath', ''));
begin
  if auth.uid() is null or not private.is_active_member(auth.uid()) or private.is_ai_account(auth.uid()) then raise exception 'Sign in to enter.'; end if;
  select * into c from public.challenges x where x.id = challenge and x.published and private.challenges_on() and (not x.is_demo or private.demo_on());
  if c.id is null then raise exception 'That challenge isn''t here.'; end if;
  if now() < c.kickoff_at then raise exception 'Entries open at the kickoff.'; end if;
  if now() > c.deadline_at then raise exception 'The deadline has passed.'; end if;
  if char_length(t) not between 2 and 120 then raise exception 'Give your entry a title of 2 to 120 characters.'; end if;
  if char_length(coalesce(d->>'logline', '')) > 300 then raise exception 'Keep the logline to 300 characters.'; end if;
  if char_length(coalesce(d->>'credits', '')) > 500 then raise exception 'Keep the credits to 500 characters.'; end if;
  if not coalesce((d->>'rightsConfirmed')::boolean, false) then raise exception 'Confirm that the work is yours to enter.'; end if;
  if c.kind = 'script_to_screen' then
    url := '';
    if path = '' then raise exception 'Upload your script as a PDF.'; end if;
    if split_part(path, '/', 1) <> c.id::text or split_part(path, '/', 2) <> auth.uid()::text or path !~ '\.pdf$' then raise exception 'Upload your script as a PDF.'; end if;
  else
    path := '';
    if url !~ '^https://[^\s]+$' then raise exception 'Add a link to your film that starts with https://'; end if;
  end if;
  insert into public.challenge_entries as e (challenge_id, entrant_id, title, logline, credits, film_url, script_path, script_name, rights_confirmed)
    values (c.id, auth.uid(), t, btrim(coalesce(d->>'logline', '')), btrim(coalesce(d->>'credits', '')), url, path,
      left(btrim(coalesce(d->>'scriptName', '')), 160), true)
    on conflict (challenge_id, entrant_id) do update set title = excluded.title, logline = excluded.logline, credits = excluded.credits,
      film_url = excluded.film_url, script_path = excluded.script_path, script_name = excluded.script_name, updated_at = now()
    returning e.id into id_out;
  return id_out;
end $$;

create or replace function public.withdraw_challenge_entry(entry uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.challenge_entries e using public.challenges c
    where e.id = entry and e.entrant_id = auth.uid() and c.id = e.challenge_id and now() <= c.deadline_at;
  if not found then raise exception 'That entry can''t be withdrawn now.'; end if;
end $$;

-- The team marks winners after the deadline: an award ("Winner", "Runner-up", "Best sound") and an optional place.
create or replace function public.set_challenge_entry_award(entry uuid, award text, placement int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.challenge_entries; c public.challenges;
begin
  if not private.challenges_staff() then raise exception 'Only the team can pick winners.'; end if;
  select * into e from public.challenge_entries x where x.id = entry;
  if e.id is null then raise exception 'That entry isn''t here.'; end if;
  select * into c from public.challenges x where x.id = e.challenge_id;
  if now() <= c.deadline_at then raise exception 'Pick winners after the deadline.'; end if;
  if char_length(btrim(coalesce(award, ''))) > 60 then raise exception 'Keep the award to 60 characters.'; end if;
  if placement is not null and placement not between 1 and 10 then raise exception 'Places run from 1 to 10.'; end if;
  update public.challenge_entries set award = btrim(coalesce(set_challenge_entry_award.award, '')),
    placement = case when btrim(coalesce(set_challenge_entry_award.award, '')) = '' then null else set_challenge_entry_award.placement end, updated_at = now()
    where id = e.id;
  perform private.write_audit_about('site', case when btrim(coalesce(set_challenge_entry_award.award, '')) = '' then 'Cleared an award in ' else 'Gave an award in ' end || c.title,
    'challenge_entry', e.id::text, null, null, nullif(btrim(coalesce(set_challenge_entry_award.award, '')), ''));
end $$;

-- The team hides an entry from the gallery (the entrant sees the reason), or shows it again.
create or replace function public.set_challenge_entry_hidden(entry uuid, hidden boolean, reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.challenges_staff() then raise exception 'Only the team can hide entries.'; end if;
  update public.challenge_entries set hidden = coalesce(set_challenge_entry_hidden.hidden, false),
    hidden_reason = case when coalesce(set_challenge_entry_hidden.hidden, false) then left(btrim(coalesce(reason, '')), 300) else '' end
    where id = entry;
  if not found then raise exception 'That entry isn''t here.'; end if;
  perform private.write_audit_about('site', case when coalesce(set_challenge_entry_hidden.hidden, false) then 'Hid a challenge entry' else 'Showed a challenge entry again' end,
    'challenge_entry', entry::text, null, null, nullif(left(btrim(coalesce(reason, '')), 300), ''));
end $$;

create or replace function public.publish_challenge_results(challenge uuid, published boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.challenges;
begin
  if not private.challenges_staff() then raise exception 'Only the team can publish results.'; end if;
  select * into c from public.challenges x where x.id = challenge;
  if c.id is null then raise exception 'That challenge isn''t here.'; end if;
  if coalesce(publish_challenge_results.published, false) and now() <= c.deadline_at then raise exception 'Publish the results after the deadline.'; end if;
  update public.challenges set results_published = coalesce(publish_challenge_results.published, false), updated_at = now() where id = c.id;
  perform private.write_audit_about('site', case when coalesce(publish_challenge_results.published, false) then 'Published the results of ' else 'Took down the results of ' end || c.title,
    'challenge', c.id::text);
end $$;

create or replace function private.challenge_entry_count(challenge uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.challenge_entries e where e.challenge_id = challenge and not e.hidden
$$;
create or replace function private.has_challenge_entry(challenge uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.challenge_entries e where e.challenge_id = challenge and e.entrant_id = auth.uid())
$$;

-- Every challenge this viewer may see, with how many entries it has and whether they've entered.
create or replace function public.challenges_list()
returns table (id uuid, slug text, title text, kind text, summary text, brief text, rules text, prize text, kickoff_at timestamptz,
  production_starts_at timestamptz, production_ends_at timestamptz, deadline_at timestamptz, screening_at timestamptz, kickoff_location text,
  screening_location text, kickoff_event_id uuid, screening_event_id uuid, published boolean, results_published boolean, is_demo boolean,
  entry_count int, my_entry boolean)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.slug, c.title, c.kind, c.summary, c.brief, c.rules, c.prize, c.kickoff_at, c.production_starts_at, c.production_ends_at, c.deadline_at,
    c.screening_at, c.kickoff_location, c.screening_location, c.kickoff_event_id, c.screening_event_id, c.published, c.results_published, c.is_demo,
    private.challenge_entry_count(c.id), private.has_challenge_entry(c.id)
  from public.challenges c
  order by c.deadline_at desc
$$;

-- One challenge's entries as this viewer may see them: their own always; everyone's (signed-in members) after the
-- deadline; the winners to everyone once results are published; the team's view any time. Awards show once results are published (to the team always). Script files show
-- only to their writer and the team.
create or replace function public.challenge_entries_for(challenge uuid)
returns table (id uuid, title text, logline text, credits text, film_url text, script_name text, script_path text, award text, placement int,
  hidden boolean, hidden_reason text, created_at timestamptz, updated_at timestamptz, mine boolean, entrant_id uuid, entrant_handle text,
  entrant_name text, entrant_avatar jsonb)
language sql stable security definer set search_path = '' as $$
  select e.id, e.title, e.logline, e.credits, e.film_url, e.script_name,
    case when e.entrant_id = auth.uid() or private.challenges_staff() then e.script_path else '' end,
    case when c.results_published or private.challenges_staff() then e.award else '' end,
    case when c.results_published or private.challenges_staff() then e.placement end,
    e.hidden, case when e.entrant_id = auth.uid() or private.challenges_staff() then e.hidden_reason else '' end,
    e.created_at, e.updated_at, e.entrant_id = auth.uid(), p.id, p.handle, p.display_name, to_jsonb(p.avatar)
  from public.challenge_entries e
  join public.challenges c on c.id = e.challenge_id
  left join public.profiles p on p.id = e.entrant_id
  where e.challenge_id = challenge_entries_for.challenge
    -- The challenge itself must be one this viewer may see (the same rule as the challenges table).
    and (private.is_super_admin() or (private.challenges_on() and (c.published or private.challenges_staff())))
    and (not c.is_demo or private.demo_on())
    and (e.entrant_id = auth.uid() or private.challenges_staff()
      or (auth.uid() is not null and private.is_active_member(auth.uid()) and now() > c.deadline_at and not e.hidden)
      -- Winners show to everyone, visitors included, once results are published.
      or (c.results_published and e.award <> '' and not e.hidden))
  -- Sorted by placement only once results are published (or for the team), so the order can't give the winners away.
  order by case when c.results_published or private.challenges_staff() then e.placement end nulls last, e.created_at
$$;

-- Demo challenges go with the rest of the demo content.
create or replace function public.remove_demo_content() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare people uuid[]; n_people int; n_projects int; n_spaces int; n_events int; n_calls int; n_challenges int;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can remove demo content.'; end if;
  select coalesce(array_agg(p.id), '{}') into people from public.profiles p where p.is_demo;
  n_people := cardinality(people);
  -- Chats with demo people go first, whole conversations included.
  delete from public.conversations c where exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.profile_id = any (people));
  delete from public.casting_calls where is_demo or created_by = any (people);
  get diagnostics n_calls = row_count;
  delete from public.challenges where is_demo;
  get diagnostics n_challenges = row_count;
  delete from public.events where is_demo;
  get diagnostics n_events = row_count;
  delete from public.projects where is_demo;
  get diagnostics n_projects = row_count;
  delete from public.spaces where is_demo;
  get diagnostics n_spaces = row_count;
  delete from auth.users where id = any (people);
  update public.community_modules set enabled = false, updated_at = now() where id = 'demo_content';
  perform private.write_audit('module', 'Removed demo content', n_people || ' people, ' || n_projects || ' projects, ' || n_spaces || ' Spaces, ' || n_events || ' events, ' || n_calls || ' casting calls, ' || n_challenges || ' challenges');
  return jsonb_build_object('people', n_people, 'projects', n_projects, 'spaces', n_spaces, 'events', n_events, 'castingCalls', n_calls, 'challenges', n_challenges);
end $$;

revoke execute on function public.save_challenge(uuid, jsonb), public.delete_challenge(uuid), public.submit_challenge_entry(uuid, jsonb),
  public.withdraw_challenge_entry(uuid), public.set_challenge_entry_award(uuid, text, int), public.set_challenge_entry_hidden(uuid, boolean, text),
  public.publish_challenge_results(uuid, boolean) from public, anon;
grant execute on function public.save_challenge(uuid, jsonb), public.delete_challenge(uuid), public.submit_challenge_entry(uuid, jsonb),
  public.withdraw_challenge_entry(uuid), public.set_challenge_entry_award(uuid, text, int), public.set_challenge_entry_hidden(uuid, boolean, text),
  public.publish_challenge_results(uuid, boolean) to authenticated;
grant execute on function public.challenges_list(), public.challenge_entries_for(uuid) to anon, authenticated;
