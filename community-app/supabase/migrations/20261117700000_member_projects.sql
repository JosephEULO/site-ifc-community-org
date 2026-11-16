-- Joey, Nov 16 ("Yes, do that"): until paid memberships start, every member can create projects, with two guardrails.
--   1. At most 3 new projects a day per member (a rolling 24 hours). Moderators and the Super Admin have no limit.
--   2. A reported project is hidden from everyone except its owner and moderators until a moderator looks at it.
-- Member project creation is one Admin switch, Admin > Modules > Member projects, on to start. Switched off, creating
-- projects goes back to the Filmmaker membership and up (and the team). The report rule holds either way.
-- Projects had no way to be reported (reports are for posts and comments), so this adds project reports with their
-- own queue for moderators: Leave it up shows the project again, Hide keeps it hidden until a moderator shows it again.
-- Safe to run more than once.

-- The switch --------------------------------------------------------------------------------------------------------
insert into public.community_modules (id, enabled) values ('member_projects', true) on conflict (id) do nothing;

-- A moderator's hide --------------------------------------------------------------------------------------------------
alter table public.projects add column if not exists hidden_at timestamptz;
alter table public.projects add column if not exists hidden_by uuid references public.profiles (id) on delete set null;

-- Project reports ------------------------------------------------------------------------------------------------------
create table if not exists public.project_reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  reporter_id uuid references public.profiles (id) on delete set null,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'other')),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolution_note text check (char_length(resolution_note) <= 500),
  constraint project_report_closed_when_resolved check ((status = 'open') = (resolved_at is null)),
  constraint project_report_other_needs_a_note check (reason <> 'other' or char_length(btrim(note)) > 0)
);
create index if not exists project_reports_open_by_project on public.project_reports (project_id) where status = 'open';
create index if not exists project_reports_by_reporter on public.project_reports (reporter_id, created_at);
create unique index if not exists project_reports_one_open_each on public.project_reports (project_id, reporter_id) where status = 'open';
alter table public.project_reports enable row level security;
revoke all on public.project_reports from public, anon, authenticated;
grant select on public.project_reports to authenticated;
grant select, insert, update, delete on public.project_reports to service_role;
drop policy if exists "moderators see project reports, members their own" on public.project_reports;
create policy "moderators see project reports, members their own" on public.project_reports for select to authenticated
  using (reporter_id = auth.uid() or private.can_moderate());

-- Who sees a project ----------------------------------------------------------------------------------------------------
create or replace function private.project_under_review(project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_reports r where r.project_id = project and r.status = 'open')
$$;

/** A project is shown unless a moderator hid it or a report waits for a moderator; its owner and moderators always see it. */
create or replace function private.project_visible(project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects p
     where p.id = project
       and ((p.hidden_at is null and not private.project_under_review(p.id)) or p.owner_id = auth.uid() or private.can_moderate()))
$$;

drop policy if exists "reported and hidden projects wait for a moderator" on public.projects;
create policy "reported and hidden projects wait for a moderator" on public.projects as restrictive for select
  using ((hidden_at is null and not private.project_under_review(id)) or owner_id = auth.uid() or private.can_moderate());

-- Who can create ---------------------------------------------------------------------------------------------------------
create or replace function private.can_create_project() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and exists (select 1 from public.profiles p where p.id = auth.uid() and p.deleted_at is null and p.trashed_at is null)
     and (private.can_moderate() or private.meets_tier('filmmaker') or private.module_on('member_projects'))
$$;

/** The daily limit, or null for the team (no limit). */
create or replace function private.project_daily_limit() returns integer
language sql stable security definer set search_path = '' as $$
  select case when private.can_moderate() then null else 3 end
$$;

/** What the Create a Project button needs: may I create, how many are left today, and when the next one frees up. */
create or replace function public.my_project_allowance() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cap integer := private.project_daily_limit();
  made integer;
  next_at timestamptz;
begin
  if not private.can_create_project() then
    return jsonb_build_object('canCreate', false, 'limit', cap, 'left', 0, 'nextAt', null);
  end if;
  if cap is null then return jsonb_build_object('canCreate', true, 'limit', null, 'left', null, 'nextAt', null); end if;
  select count(*), min(x.created_at) + interval '1 day' into made, next_at
    from (select p.created_at from public.projects p
           where p.owner_id = auth.uid() and p.kind = 'project' and p.created_at > now() - interval '1 day'
           order by p.created_at desc limit cap) x;
  return jsonb_build_object('canCreate', made < cap, 'limit', cap, 'left', greatest(cap - made, 0),
    'nextAt', case when made >= cap then next_at end);
end $$;
revoke execute on function public.my_project_allowance() from public, anon;
grant execute on function public.my_project_allowance() to authenticated;

create or replace function public.create_project(d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  id uuid;
  k text := coalesce(d->>'stageKey', 'development');
  cap integer;
  made integer;
  wait interval;
begin
  if auth.uid() is null then raise exception 'Sign in to create a project.'; end if;
  if not private.can_create_project() then raise exception 'Creating projects comes with the Filmmaker membership and up.'; end if;
  cap := private.project_daily_limit();
  if cap is not null then
    -- One at a time per member, so two quick clicks can't both slip under the limit.
    perform pg_advisory_xact_lock(hashtext('create_project:' || auth.uid()::text));
    select count(*), min(x.created_at) + interval '1 day' - now() into made, wait
      from (select p.created_at from public.projects p
             where p.owner_id = auth.uid() and p.kind = 'project' and p.created_at > now() - interval '1 day'
             order by p.created_at desc limit cap) x;
    if made >= cap then
      raise exception '%', 'You’ve started ' || cap || ' projects today, which is the daily limit. You can start another '
        || case when wait < interval '1 hour' then 'in under an hour.'
                else 'in about ' || ceil(extract(epoch from wait) / 3600)::int || case when wait <= interval '1 hour' then ' hour.' else ' hours.' end end;
    end if;
  end if;
  perform private.check_project_input(d);
  insert into public.projects (title, kind, stage, stage_key, summary, looking_for, genre, format, location, needs, owner_id)
  values (btrim(d->>'title'), 'project', private.stage_label(k), k, btrim(d->>'summary'), private.json_texts(d->'lookingFor'),
    btrim(coalesce(d->>'genre', '')), coalesce(d->>'format', ''), btrim(coalesce(d->>'location', '')),
    private.clean_needs(private.json_texts(d->'needs')), auth.uid())
  returning projects.id into id;
  insert into public.project_members (project_id, profile_id, role) values (id, auth.uid(), 'Creator') on conflict do nothing;
  return id;
end $$;

-- Reporting a project ----------------------------------------------------------------------------------------------------
create or replace function public.report_project(project uuid, reason text, note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.projects;
  clean text := btrim(coalesce(note, ''));
  result uuid;
begin
  if me is null then raise exception 'Join the Collective to report something.'; end if;
  if exists (select 1 from public.profiles x where x.id = me and x.deleted_at is not null) then raise exception 'This account was deleted.'; end if;
  select * into p from public.projects x where x.id = report_project.project and x.trashed_at is null and x.kind = 'project';
  if p.id is null or not private.project_visible(p.id) then raise exception 'That project isn''t here.'; end if;
  if p.owner_id = me then raise exception 'You can''t report your own project.'; end if;
  if reason is null or reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'other') then
    raise exception 'Pick a reason.';
  end if;
  if char_length(clean) > 500 then raise exception 'Keep the note under 500 characters.'; end if;
  if reason = 'other' and clean = '' then raise exception 'Say what''s wrong, so a moderator knows what to look for.'; end if;
  if exists (select 1 from public.project_reports r where r.project_id = p.id and r.reporter_id = me and r.status = 'open') then
    raise exception 'You''ve already reported this project. A moderator will look at it.';
  end if;
  if (select count(*) from public.project_reports r where r.reporter_id = me and r.created_at > now() - interval '1 day') >= 10 then
    raise exception 'You''ve reported 10 projects today. If something else needs a look, tell a moderator.';
  end if;
  insert into public.project_reports (project_id, reporter_id, reason, note) values (p.id, me, reason, clean) returning id into result;
  perform private.write_audit('project', 'Reported ' || private.display_name_of(p.owner_id) || '''s project ' || left(p.title, 60),
    private.reason_label(reason) || '. Hidden until a moderator looks at it.');
  return result;
end $$;
revoke execute on function public.report_project(uuid, text, text) from public, anon;
grant execute on function public.report_project(uuid, text, text) to authenticated;

/** Reported projects waiting for a moderator, oldest first (null for anyone else). */
create or replace function public.project_report_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.can_moderate() then return null; end if;
  return coalesce((
    select jsonb_agg(item order by first_at)
    from (
      select min(r.created_at) as first_at,
        jsonb_build_object(
          'projectId', p.id, 'title', p.title, 'summary', p.summary,
          'owner', private.member_card((select a from public.profiles a where a.id = p.owner_id)),
          'hidden', p.hidden_at is not null, 'createdAt', p.created_at, 'firstReportedAt', min(r.created_at),
          'reports', jsonb_agg(jsonb_build_object('id', r.id, 'reason', r.reason, 'note', r.note, 'createdAt', r.created_at) order by r.created_at)
        ) as item
      from public.project_reports r
      join public.projects p on p.id = r.project_id and p.trashed_at is null
      where r.status = 'open'
      group by p.id
    ) x), '[]'::jsonb);
end $$;
revoke execute on function public.project_report_queue() from public, anon;
grant execute on function public.project_report_queue() to authenticated;

/** A moderator's answer to every open report on a project: dismiss (the project shows again) or hide. */
create or replace function public.resolve_project_report(project uuid, action text, note text default '') returns integer
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects;
  clean text := nullif(btrim(coalesce(note, '')), '');
  n int := 0;
  reporter uuid;
begin
  if not private.can_moderate() then raise exception 'Only moderators handle reports.'; end if;
  if action is null or action not in ('dismiss', 'hide') then raise exception 'Choose Leave it up or Hide.'; end if;
  if char_length(coalesce(clean, '')) > 500 then raise exception 'Keep the note under 500 characters.'; end if;
  select * into p from public.projects x where x.id = resolve_project_report.project for update;
  if p.id is null then raise exception 'That project isn''t here.'; end if;
  if not private.project_under_review(p.id) then raise exception 'These reports were already handled.'; end if;
  if action = 'hide' then
    update public.projects set hidden_at = coalesce(hidden_at, now()), hidden_by = coalesce(hidden_by, auth.uid()) where id = p.id;
    perform private.notify_link(p.owner_id, 'report_outcome', null, '/projects/' || p.id::text, 'project_hidden');
  end if;
  for reporter in
    update public.project_reports r set status = case when action = 'hide' then 'actioned' else 'dismissed' end,
        resolved_at = now(), resolved_by = auth.uid(), resolution_note = clean
      where r.project_id = p.id and r.status = 'open'
      returning r.reporter_id
  loop
    n := n + 1;
    perform private.notify_link(reporter, 'report_outcome', null, '/projects/' || p.id::text, case when action = 'hide' then 'hidden' else 'dismissed' end);
  end loop;
  perform private.write_audit('project',
    case when action = 'hide' then 'Hid ' || private.display_name_of(p.owner_id) || '''s project ' || left(p.title, 60) || ' after a report'
         else 'Left up ' || private.display_name_of(p.owner_id) || '''s project ' || left(p.title, 60) || ' after a report' end,
    n || case when n = 1 then ' report' else ' reports' end || coalesce('. Note: "' || clean || '"', ''));
  return n;
end $$;
revoke execute on function public.resolve_project_report(uuid, text, text) from public, anon;
grant execute on function public.resolve_project_report(uuid, text, text) to authenticated;

/** A moderator shows a hidden project again, or hides one without a report. */
create or replace function public.set_project_hidden(project uuid, hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.projects;
begin
  if not private.can_moderate() then raise exception 'Only moderators can hide or show a project.'; end if;
  select * into p from public.projects x where x.id = set_project_hidden.project and x.trashed_at is null for update;
  if p.id is null then raise exception 'That project isn''t here.'; end if;
  if hidden is null then raise exception 'Choose Hide or Show.'; end if;
  if hidden = (p.hidden_at is not null) then return; end if;
  update public.projects set hidden_at = case when hidden then now() end, hidden_by = case when hidden then auth.uid() end where id = p.id;
  perform private.write_audit('project',
    case when hidden then 'Hid ' else 'Showed again ' end || private.display_name_of(p.owner_id) || '''s project ' || left(p.title, 60), null);
end $$;
revoke execute on function public.set_project_hidden(uuid, boolean) from public, anon;
grant execute on function public.set_project_hidden(uuid, boolean) to authenticated;

/** For the project's own page: 'in_review', 'hidden' or null. Only its owner and moderators get an answer. */
create or replace function public.project_review_state(project uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when p.hidden_at is not null then 'hidden' when private.project_under_review(p.id) then 'in_review' end
    from public.projects p
   where p.id = project and (p.owner_id = auth.uid() or private.can_moderate())
$$;
revoke execute on function public.project_review_state(uuid) from public, anon;
grant execute on function public.project_review_state(uuid) to authenticated;

-- Hidden projects can't be joined, followed or saved by others ------------------------------------------------------------
do $$
declare
  f text;
  body text;
  pairs text[][] := array[
    array['public.request_to_join(uuid,text,text)', 'where x.id = project and x.trashed_at is null;', 'where x.id = project and x.trashed_at is null and private.project_visible(x.id);'],
    array['public.toggle_project_bookmark(uuid)', 'p.id = toggle_project_bookmark.project and p.trashed_at is null)', 'p.id = toggle_project_bookmark.project and p.trashed_at is null and private.project_visible(p.id))'],
    array['public.toggle_project_interest(uuid)', 'p.id = toggle_project_interest.project and p.trashed_at is null)', 'p.id = toggle_project_interest.project and p.trashed_at is null and private.project_visible(p.id))']
  ];
  i int;
begin
  for i in 1 .. array_length(pairs, 1) loop
    f := pairs[i][1];
    body := pg_get_functiondef(f::regprocedure);
    if position(pairs[i][3] in body) > 0 then continue; end if;
    if position(pairs[i][2] in body) = 0 then raise exception 'File 61: % has changed; ask the builder before running this file.', f; end if;
    execute replace(body, pairs[i][2], pairs[i][3]);
  end loop;
end $$;
