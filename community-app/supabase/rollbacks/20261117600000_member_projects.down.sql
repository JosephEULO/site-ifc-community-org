-- Undo 20261117600000_member_projects: creating projects goes back to the Filmmaker membership and up (and the team),
-- with no daily limit; project reports, their queue and the moderator's hide on projects are removed.
do $$
declare
  f text;
  body text;
  pairs text[][] := array[
    array['public.request_to_join(uuid,text,text)', 'where x.id = project and x.trashed_at is null and private.project_visible(x.id);', 'where x.id = project and x.trashed_at is null;'],
    array['public.toggle_project_bookmark(uuid)', 'p.id = toggle_project_bookmark.project and p.trashed_at is null and private.project_visible(p.id))', 'p.id = toggle_project_bookmark.project and p.trashed_at is null)'],
    array['public.toggle_project_interest(uuid)', 'p.id = toggle_project_interest.project and p.trashed_at is null and private.project_visible(p.id))', 'p.id = toggle_project_interest.project and p.trashed_at is null)']
  ];
  i int;
begin
  for i in 1 .. array_length(pairs, 1) loop
    f := pairs[i][1];
    body := pg_get_functiondef(f::regprocedure);
    if position(pairs[i][2] in body) > 0 then execute replace(body, pairs[i][2], pairs[i][3]); end if;
  end loop;
end $$;

create or replace function private.can_create_project() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (private.can_moderate() or private.meets_tier('filmmaker'))
$$;

create or replace function public.create_project(d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare id uuid; k text := coalesce(d->>'stageKey', 'development');
begin
  if auth.uid() is null then raise exception 'Sign in to create a project.'; end if;
  if not private.can_create_project() then raise exception 'Creating projects comes with the Filmmaker membership and up.'; end if;
  perform private.check_project_input(d);
  insert into public.projects (title, kind, stage, stage_key, summary, looking_for, genre, format, location, needs, owner_id)
  values (btrim(d->>'title'), 'project', private.stage_label(k), k, btrim(d->>'summary'), private.json_texts(d->'lookingFor'),
    btrim(coalesce(d->>'genre', '')), coalesce(d->>'format', ''), btrim(coalesce(d->>'location', '')),
    private.clean_needs(private.json_texts(d->'needs')), auth.uid())
  returning projects.id into id;
  insert into public.project_members (project_id, profile_id, role) values (id, auth.uid(), 'Creator') on conflict do nothing;
  return id;
end $$;

drop policy if exists "reported and hidden projects wait for a moderator" on public.projects;
drop function if exists public.project_review_state(uuid);
drop function if exists public.set_project_hidden(uuid, boolean);
drop function if exists public.resolve_project_report(uuid, text, text);
drop function if exists public.project_report_queue();
drop function if exists public.report_project(uuid, text, text);
drop function if exists public.my_project_allowance();
drop function if exists private.project_daily_limit();
drop function if exists private.project_visible(uuid);
drop function if exists private.project_under_review(uuid);
drop table if exists public.project_reports;
alter table public.projects drop column if exists hidden_by;
alter table public.projects drop column if exists hidden_at;
delete from public.community_modules where id = 'member_projects';
