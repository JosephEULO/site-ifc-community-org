-- Code check M1 (Nov 16): the Admin switches for Events, Projects, Actors & Crew, the Resource library, Messages,
-- Lounge chat, Casting calls, the Job board, Rough Cuts, the Screening room and Polls now hold in the database, not
-- only in the browser. While a switch is off:
--   * members and visitors can't read or write that feature's rows straight through the API (a restrictive rule);
--   * nothing new can be added through the site's own functions either (a guard on insert, which also catches
--     functions that run with the owner's rights);
--   * Actors & Crew search and the Messages inbox say it's off.
-- Moderators and the Super Admin keep full access, so they can set things up before switching a feature on.
-- Server jobs (the service role, scheduled jobs) are never stopped. Polls only stop new polls and votes; polls already
-- on posts stay readable, as on the site. Discover has no rows of its own; its sections follow their own switches.

create or replace function private.module_on(id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.community_modules m where m.id = $1), true)
$$;
create or replace function private.module_open(id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.module_on($1) or private.can_moderate()
$$;
create or replace function private.film_module(kind text) returns text
language sql immutable set search_path = '' as $$
  select case when kind = 'screening' then 'screening' else 'rough_cuts' end
$$;
create or replace function private.film_open(film uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select private.module_open(private.film_module(f.kind)) from public.films f where f.id = film), true)
$$;
create or replace function private.project_open(project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.kind <> 'project' or private.module_open('projects') from public.projects p where p.id = project), true)
$$;
revoke execute on function private.module_on(text), private.module_open(text), private.film_module(text),
  private.film_open(uuid), private.project_open(uuid) from public;
grant execute on function private.module_on(text), private.module_open(text), private.film_module(text),
  private.film_open(uuid), private.project_open(uuid) to anon, authenticated;

-- What a member sees when they try to add something to a switched-off feature.
create or replace function private.module_off_message(id text) returns text
language sql immutable set search_path = '' as $$
  select case id
    when 'events' then 'Events are switched off right now.'
    when 'projects' then 'Projects are switched off right now.'
    when 'talent' then 'Actors & Crew is switched off right now.'
    when 'resources' then 'The resource library is switched off right now.'
    when 'messages' then 'Messages are switched off right now.'
    when 'lounge_chat' then 'Lounge chat is switched off right now.'
    when 'casting' then 'Casting calls are switched off right now.'
    when 'jobs' then 'The job board is switched off right now.'
    when 'rough_cuts' then 'Rough Cuts is switched off right now.'
    when 'screening' then 'The Screening room is switched off right now.'
    when 'polls' then 'Polls and questions are switched off right now.'
    else 'This part of the site is switched off right now.' end
$$;

create or replace function private.module_insert_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m text := tg_argv[0];
begin
  -- Only people (signed in or not) are stopped; the service role and scheduled jobs carry no such role.
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') then return new; end if;
  if m = 'films' then m := private.film_module(new.kind);
  elsif m = 'film_child' then select private.film_module(f.kind) into m from public.films f where f.id = new.film_id;
  elsif m = 'applications' then m := case when new.casting_call_id is not null then 'casting' else 'jobs' end;
  elsif m = 'projects' then
    if new.kind <> 'project' then return new; end if;
  elsif m = 'project_child' then
    if not exists (select 1 from public.projects p where p.id = new.project_id and p.kind = 'project') then return new; end if;
    m := 'projects';
  end if;
  if m is null or private.module_open(m) then return new; end if;
  raise exception '%', private.module_off_message(m);
end $$;

do $$
declare r record;
begin
  for r in select * from (values
    -- table, rule while the switch is off, guard argument
    ('events', $r$private.module_open('events')$r$, 'events'),
    ('event_rsvps', $r$private.module_open('events')$r$, 'events'),
    ('event_features', $r$private.module_open('events')$r$, 'events'),
    ('projects', $r$kind <> 'project' or private.module_open('projects')$r$, 'projects'),
    ('project_members', $r$private.project_open(project_id)$r$, 'project_child'),
    ('project_requests', $r$private.project_open(project_id)$r$, 'project_child'),
    ('project_follows', $r$private.project_open(project_id)$r$, 'project_child'),
    ('project_bookmarks', $r$private.project_open(project_id)$r$, 'project_child'),
    ('project_features', $r$private.project_open(project_id)$r$, 'project_child'),
    ('talent_listings', $r$private.module_open('talent')$r$, 'talent'),
    ('talent_contacts', $r$private.module_open('talent')$r$, 'talent'),
    ('resources', $r$private.module_open('resources')$r$, 'resources'),
    ('resource_versions', $r$private.module_open('resources')$r$, 'resources'),
    ('conversations', $r$private.module_open('messages')$r$, 'messages'),
    ('conversation_members', $r$private.module_open('messages')$r$, 'messages'),
    ('direct_messages', $r$private.module_open('messages')$r$, 'messages'),
    ('lounge_messages', $r$private.module_open('lounge_chat')$r$, 'lounge_chat'),
    ('casting_calls', $r$private.module_open('casting')$r$, 'casting'),
    ('jobs', $r$private.module_open('jobs')$r$, 'jobs'),
    ('applications', $r$private.module_open(case when casting_call_id is not null then 'casting' else 'jobs' end)$r$, 'applications'),
    ('films', $r$private.module_open(private.film_module(kind))$r$, 'films'),
    ('film_feedback', $r$private.film_open(film_id)$r$, 'film_child'),
    ('film_votes', $r$private.film_open(film_id)$r$, 'film_child'),
    ('film_awards', $r$private.film_open(film_id)$r$, 'film_child'),
    ('film_versions', $r$private.film_open(film_id)$r$, 'film_child')
  ) v(tbl, rule, guard)
  loop
    continue when to_regclass('public.' || r.tbl) is null; -- a feature whose file hasn't been run yet
    execute format('drop policy if exists "module switch" on public.%I', r.tbl);
    execute format('create policy "module switch" on public.%I as restrictive for all to anon, authenticated using (%s) with check (%s)', r.tbl, r.rule, r.rule);
    execute format('drop trigger if exists module_switch_guard on public.%I', r.tbl);
    execute format('create trigger module_switch_guard before insert on public.%I for each row execute function private.module_insert_guard(%L)', r.tbl, r.guard);
  end loop;
  -- Polls: only new polls and votes stop.
  for r in select unnest(array['poll_options', 'poll_votes', 'answer_votes']) tbl loop
    execute format('drop policy if exists "module switch" on public.%I', r.tbl);
    execute format('create policy "module switch" on public.%I as restrictive for insert to anon, authenticated with check (private.module_open(%L))', r.tbl, 'polls');
    execute format('drop trigger if exists module_switch_guard on public.%I', r.tbl);
    execute format('create trigger module_switch_guard before insert on public.%I for each row execute function private.module_insert_guard(%L)', r.tbl, 'polls');
  end loop;
end $$;

-- Actors & Crew search and the Messages inbox run with the owner's rights, so they check the switch themselves.
do $$
declare def text;
begin
  def := pg_get_functiondef('public.find_talent(text, text, text, text, boolean, integer)'::regprocedure);
  if position('module_open' in def) = 0 then
    def := replace(def, 'begin
  if side not in', 'begin
  if not private.module_open(''talent'') then raise exception ''Actors & Crew is switched off right now.''; end if;
  if side not in');
    execute def;
  end if;
  def := pg_get_functiondef('public.my_conversations(boolean)'::regprocedure);
  if position('module_open' in def) = 0 then
    def := replace(def, 'where mine.profile_id = auth.uid() and (include_archived', 'where private.module_open(''messages'') and mine.profile_id = auth.uid() and (include_archived');
    execute def;
  end if;
end $$;
