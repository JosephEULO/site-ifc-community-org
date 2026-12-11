-- The Projects page (Joey's mockup 08, 2026-11-16; his yes to the defaults, and "Filmmaker tier and up can create a
-- project; Interested = follow for updates, separate from Ask to join"):
--   1. Each project gets a stage from five (In Development, Pre-Production, In Production, Post-Production, Completed),
--      a genre, a format, a place and need tags (crew, cast, collaborators, locations, writers). The old free-text
--      stage stays and is kept in step, so older screens keep working.
--   2. Members on the Filmmaker tier and up, moderators and the Super Admin create projects; owners and staff edit
--      them. Staff can still edit every project.
--   3. Interested: a member follows a project for updates. It's separate from Ask to join. Owners see the count.
--   4. Saved projects: a private list each member keeps.
--   5. Featured projects: up to 8, picked by moderators and the Super Admin, audit-logged.
--   6. project_directory() returns all of that per project, with up to 3 faces from the team and its size.
-- Rollback: supabase/rollbacks/20261117010000_projects_directory.down.sql

-- 1. Stage, genre, format, place, needs ---------------------------------------------------------------------------------

alter table public.projects
  add column stage_key text not null default 'development'
    check (stage_key in ('development', 'pre_production', 'production', 'post_production', 'completed')),
  add column genre text not null default '' check (char_length(genre) <= 40),
  add column format text not null default ''
    check (format in ('', 'Short', 'Feature', 'Series', 'Anthology', 'Documentary', 'Music Video', 'Web Series', 'Other')),
  add column location text not null default '' check (char_length(location) <= 80),
  add column needs text[] not null default '{}'
    check (needs <@ array['crew', 'cast', 'collaborators', 'locations', 'writers']::text[]);

-- Today's free-text stages, read into the five.
update public.projects set stage_key = case
  when stage ~* 'complete|released|finished|wrapped|festival|distribution' then 'completed'
  when stage ~* 'post|edit|picture lock|color|mix' then 'post_production'
  when stage ~* 'pre' then 'pre_production'
  when stage ~* 'production|shooting|filming|casting' then 'production'
  else 'development' end;

create function private.stage_label(k text) returns text
language sql immutable set search_path = '' as $$
  select case k when 'pre_production' then 'Pre-Production' when 'production' then 'In Production'
    when 'post_production' then 'Post-Production' when 'completed' then 'Completed' else 'In Development' end
$$;

-- 2. Creating and editing projects -----------------------------------------------------------------------------------------

create function private.clean_needs(n text[]) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(x order by x), '{}') from (select distinct lower(btrim(x)) x from unnest(coalesce(n, '{}')) x) d
  where x in ('crew', 'cast', 'collaborators', 'locations', 'writers')
$$;

create function private.check_project_input(d jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if char_length(btrim(coalesce(d->>'title', ''))) not between 3 and 100 then raise exception 'Project titles need 3 to 100 characters.'; end if;
  if char_length(btrim(coalesce(d->>'summary', ''))) not between 10 and 300 then raise exception 'Describe the project in 10 to 300 characters.'; end if;
  if coalesce(d->>'stageKey', 'development') not in ('development', 'pre_production', 'production', 'post_production', 'completed') then
    raise exception 'Choose a stage.';
  end if;
  if coalesce(d->>'format', '') not in ('', 'Short', 'Feature', 'Series', 'Anthology', 'Documentary', 'Music Video', 'Web Series', 'Other') then
    raise exception 'Choose a format.';
  end if;
  if char_length(btrim(coalesce(d->>'genre', ''))) > 40 then raise exception 'Keep the genre to 40 characters.'; end if;
  if char_length(btrim(coalesce(d->>'location', ''))) > 80 then raise exception 'Keep the place to 80 characters.'; end if;
  if jsonb_typeof(coalesce(d->'lookingFor', '[]')) <> 'array' or jsonb_array_length(coalesce(d->'lookingFor', '[]')) > 8 then
    raise exception 'List up to 8 roles you''re looking for.';
  end if;
end $$;

create function private.json_texts(a jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(left(btrim(x), 60)) filter (where btrim(x) <> ''), '{}') from jsonb_array_elements_text(coalesce(a, '[]')) x
$$;

create function private.can_create_project() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (private.can_moderate() or private.meets_tier('filmmaker'))
$$;

-- For the page: whether to show Create a Project or the membership note.
create function public.can_i_create_projects() returns boolean
language sql stable security definer set search_path = '' as $$ select private.can_create_project() $$;

create function public.create_project(d jsonb) returns uuid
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

-- The owner or the team edits a project's details (pictures and the About text keep their own tools).
create function public.save_project(project uuid, d jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.projects; k text := coalesce(d->>'stageKey', 'development');
begin
  select * into p from public.projects x where x.id = save_project.project and x.trashed_at is null;
  if p.id is null then raise exception 'That project isn''t here.'; end if;
  if not (private.can_moderate() or p.owner_id = auth.uid()) then raise exception 'Only the project''s owner or the team can edit it.'; end if;
  perform private.check_project_input(d);
  update public.projects set title = btrim(d->>'title'), summary = btrim(d->>'summary'), stage_key = k,
    stage = case when p.kind = 'project' then private.stage_label(k) else p.stage end,
    looking_for = private.json_texts(d->'lookingFor'), genre = btrim(coalesce(d->>'genre', '')), format = coalesce(d->>'format', ''),
    location = btrim(coalesce(d->>'location', '')), needs = private.clean_needs(private.json_texts(d->'needs')), updated_at = now()
  where id = p.id;
end $$;

-- 3. Interested (follow for updates) -----------------------------------------------------------------------------------

create table public.project_follows (
  project_id uuid not null references public.projects (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, profile_id)
);
alter table public.project_follows enable row level security;
create policy "see your own follows" on public.project_follows for select using (profile_id = auth.uid());
grant select on public.project_follows to authenticated;
grant select, insert, update, delete on public.project_follows to service_role;

create function public.toggle_project_interest(project uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to follow a project.'; end if;
  if not exists (select 1 from public.projects p where p.id = toggle_project_interest.project and p.trashed_at is null) then
    raise exception 'That project isn''t here.';
  end if;
  delete from public.project_follows f where f.project_id = toggle_project_interest.project and f.profile_id = auth.uid();
  if found then return false; end if;
  insert into public.project_follows (project_id, profile_id) values (toggle_project_interest.project, auth.uid());
  return true;
end $$;

-- 4. Saved projects -------------------------------------------------------------------------------------------------------

create table public.project_bookmarks (
  project_id uuid not null references public.projects (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, profile_id)
);
alter table public.project_bookmarks enable row level security;
create policy "see your own saved projects" on public.project_bookmarks for select using (profile_id = auth.uid());
grant select on public.project_bookmarks to authenticated;
grant select, insert, update, delete on public.project_bookmarks to service_role;

create function public.toggle_project_bookmark(project uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to save a project.'; end if;
  if not exists (select 1 from public.projects p where p.id = toggle_project_bookmark.project and p.trashed_at is null) then
    raise exception 'That project isn''t here.';
  end if;
  delete from public.project_bookmarks b where b.project_id = toggle_project_bookmark.project and b.profile_id = auth.uid();
  if found then return false; end if;
  insert into public.project_bookmarks (project_id, profile_id) values (toggle_project_bookmark.project, auth.uid());
  return true;
end $$;

-- 5. Featured projects ----------------------------------------------------------------------------------------------------

create table public.project_features (
  project_id uuid primary key references public.projects (id) on delete cascade,
  rank smallint not null check (rank between 1 and 8),
  picked_by uuid references public.profiles (id) on delete set null,
  picked_at timestamptz not null default now()
);
alter table public.project_features enable row level security;
create policy "everyone sees featured projects" on public.project_features for select using (true);
grant select on public.project_features to anon, authenticated;
grant select, insert, update, delete on public.project_features to service_role;

create function public.save_featured_projects(projects uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare picked uuid[] := coalesce((select array_agg(x order by ord) from (
  select distinct on (x) x, ord from unnest(coalesce(save_featured_projects.projects, '{}')) with ordinality as u (x, ord) order by x, ord) d), '{}');
begin
  if not private.can_moderate() then raise exception 'Only the team can pick featured projects.'; end if;
  if cardinality(picked) > 8 then raise exception 'Feature up to 8 projects.'; end if;
  if exists (select 1 from unnest(picked) x where not exists (select 1 from public.projects p where p.id = x and p.kind = 'project' and p.trashed_at is null)) then
    raise exception 'Only projects can be featured.';
  end if;
  delete from public.project_features where true;
  insert into public.project_features (project_id, rank, picked_by)
    select x, ord::smallint, auth.uid() from unnest(picked) with ordinality as u (x, ord);
  perform private.write_audit('project', 'Changed featured projects', cardinality(picked) || ' featured');
end $$;

-- 6. The directory --------------------------------------------------------------------------------------------------------

-- Interested counts are public numbers, though each member's follows are private.
create function private.project_interest_count(project uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from public.project_follows f where f.project_id = project_interest_count.project
$$;

-- One row per project the caller may see (the projects table's own rules apply: this runs as the caller).
create function public.project_directory() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'stageKey', p.stage_key, 'genre', p.genre, 'format', p.format, 'location', p.location, 'needs', to_jsonb(p.needs),
    'featuredRank', f.rank, 'createdAt', p.created_at,
    'interested', private.project_interest_count(p.id),
    'iAmInterested', exists (select 1 from public.project_follows x where x.project_id = p.id and x.profile_id = auth.uid()),
    'saved', exists (select 1 from public.project_bookmarks x where x.project_id = p.id and x.profile_id = auth.uid()),
    'teamSize', (select count(*) from public.project_members m where m.project_id = p.id),
    'faces', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'handle', t.handle, 'display_name', t.display_name, 'avatar', t.avatar))
      from (select pr.id, pr.handle, pr.display_name, pr.avatar from public.project_members m join public.profiles pr on pr.id = m.profile_id
            where m.project_id = p.id and pr.deleted_at is null order by m.joined_at limit 3) t), '[]')
  ) order by p.created_at desc), '[]')
  from public.projects p left join public.project_features f on f.project_id = p.id
  where p.kind = 'project' and p.trashed_at is null
$$;

-- Grants --------------------------------------------------------------------------------------------------------------------

revoke execute on function public.can_i_create_projects(), public.create_project(jsonb), public.save_project(uuid, jsonb), public.toggle_project_interest(uuid),
  public.toggle_project_bookmark(uuid), public.save_featured_projects(uuid[]), public.project_directory() from public, anon;
grant execute on function public.can_i_create_projects(), public.create_project(jsonb), public.save_project(uuid, jsonb), public.toggle_project_interest(uuid),
  public.toggle_project_bookmark(uuid), public.save_featured_projects(uuid[]), public.project_directory() to authenticated;
grant execute on function public.project_directory() to anon;
revoke execute on function private.clean_needs(text[]), private.check_project_input(jsonb), private.json_texts(jsonb),
  private.can_create_project() from public, anon;
grant execute on function private.can_create_project() to authenticated;
revoke execute on function private.project_interest_count(uuid) from public;
grant execute on function private.project_interest_count(uuid) to anon, authenticated;
grant execute on function private.stage_label(text) to authenticated, anon;
