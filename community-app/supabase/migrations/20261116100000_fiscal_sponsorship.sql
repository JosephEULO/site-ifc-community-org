-- Fiscal Sponsorship (Joey, 2026-11-16: "Build it switched off"). The Collective's nonprofit status is pending, so the
-- module starts OFF; the Super Admin switches it on in Admin, Modules, once it's approved.
--   1. Members apply to sponsor a film project: title, logline, budget, timeline, and three confirmations (they hold the
--      copyright, the money raised is used for the project's charitable and educational purpose, and they accept the
--      fee terms the Super Admin writes). Staff (moderators and the Super Admin) approve or decline with a note.
--   2. An approved application becomes a sponsored project with its own public page.
--   3. Each page has a donate box. Donations stay closed (donations_on is false) until the Super Admin opens them after
--      approval and payments are set up; nothing here charges anyone or switches on a paid service.
-- While the module is off only the Super Admin sees any of it (to set it up); members and visitors see nothing.
-- Rollback: supabase/rollbacks/20261116100000_fiscal_sponsorship.down.sql

insert into public.community_modules (id, enabled) values ('fiscal_sponsorship', false) on conflict (id) do nothing;

-- The audit log names what each entry is about.
alter table public.audit_log drop constraint audit_log_target_kind_check;
alter table public.audit_log add constraint audit_log_target_kind_check
  check (target_kind in ('space', 'event', 'project', 'post', 'comment', 'member', 'support', 'bug_report', 'film', 'casting_call', 'job',
    'fiscal_application', 'fiscal_project', 'fiscal_settings'));

create function private.fiscal_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.community_modules m where m.id = 'fiscal_sponsorship'), false)
$$;
-- Who can see the module at all: everyone while it's on; only the Super Admin while it's off.
create function private.fiscal_visible() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.fiscal_on() or private.is_super_admin()
$$;
create function private.fiscal_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin() or (private.fiscal_on() and private.can_moderate())
$$;

-- The Super Admin's wording and the donations switch (one row).
create table public.fiscal_settings (
  id boolean primary key default true check (id),
  intro text not null default 'The Collective can act as fiscal sponsor for members'' film projects, so donors can give through a nonprofit. Apply below; the team reviews every application.' check (char_length(intro) <= 2000),
  fee_terms text not null default 'Fee terms will be posted here before sponsorship opens.' check (char_length(fee_terms) between 1 and 4000),
  donations_on boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.fiscal_settings (id) values (true);
alter table public.fiscal_settings enable row level security;
create policy "fiscal settings follow the module" on public.fiscal_settings for select using (private.fiscal_visible());
grant select on public.fiscal_settings to anon, authenticated;
grant select, insert, update, delete on public.fiscal_settings to service_role;

create table public.fiscal_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references public.profiles (id) on delete cascade,
  project_title text not null check (char_length(btrim(project_title)) between 3 and 120),
  logline text not null check (char_length(btrim(logline)) between 10 and 300),
  description text not null default '' check (char_length(description) <= 4000),
  budget_usd int not null check (budget_usd between 1 and 10000000),
  timeline text not null default '' check (char_length(timeline) <= 500),
  copyright_confirmed boolean not null check (copyright_confirmed),
  charitable_use_confirmed boolean not null check (charitable_use_confirmed),
  fee_terms_accepted boolean not null check (fee_terms_accepted),
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'declined', 'withdrawn')),
  decision_note text not null default '' check (char_length(decision_note) <= 1000),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index fiscal_applications_by_applicant on public.fiscal_applications (applicant_id, created_at desc);
alter table public.fiscal_applications enable row level security;
create policy "applicants see their own; staff see all" on public.fiscal_applications for select
  using (private.fiscal_visible() and (applicant_id = auth.uid() or private.fiscal_staff()));
grant select on public.fiscal_applications to authenticated;
grant select, insert, update, delete on public.fiscal_applications to service_role;

create table public.fiscal_projects (
  id uuid primary key default gen_random_uuid(),
  application_id uuid unique references public.fiscal_applications (id) on delete set null,
  owner_id uuid references public.profiles (id) on delete set null,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  logline text not null check (char_length(btrim(logline)) between 10 and 300),
  description text not null default '' check (char_length(description) <= 4000),
  goal_usd int check (goal_usd is null or goal_usd between 1 and 10000000),
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.fiscal_projects enable row level security;
create policy "published projects follow the module" on public.fiscal_projects for select
  using (private.fiscal_visible() and (published or owner_id = auth.uid() or private.fiscal_staff()));
grant select on public.fiscal_projects to anon, authenticated;
grant select, insert, update, delete on public.fiscal_projects to service_role;

create function public.submit_fiscal_application(project_title text, logline text, description text, budget_usd int, timeline text,
  copyright_confirmed boolean, charitable_use_confirmed boolean, fee_terms_accepted boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare id_out uuid;
begin
  if auth.uid() is null or not private.is_active_member(auth.uid()) or private.is_ai_account(auth.uid()) then raise exception 'Sign in to apply.'; end if;
  if not private.fiscal_visible() then raise exception 'Fiscal sponsorship isn''t open yet.'; end if;
  if not (coalesce(submit_fiscal_application.copyright_confirmed, false) and coalesce(submit_fiscal_application.charitable_use_confirmed, false)
          and coalesce(submit_fiscal_application.fee_terms_accepted, false)) then
    raise exception 'Please confirm all three statements.';
  end if;
  if (select count(*) from public.fiscal_applications a where a.applicant_id = auth.uid() and a.status = 'submitted') >= 3 then
    raise exception 'You have three applications waiting already. The team will get to them soon.';
  end if;
  insert into public.fiscal_applications (applicant_id, project_title, logline, description, budget_usd, timeline, copyright_confirmed, charitable_use_confirmed, fee_terms_accepted)
    values (auth.uid(), btrim(submit_fiscal_application.project_title), btrim(submit_fiscal_application.logline), btrim(coalesce(submit_fiscal_application.description, '')),
      submit_fiscal_application.budget_usd, btrim(coalesce(submit_fiscal_application.timeline, '')), true, true, true)
    returning fiscal_applications.id into id_out;
  return id_out;
end $$;

create function public.withdraw_fiscal_application(application uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.fiscal_applications set status = 'withdrawn' where id = application and applicant_id = auth.uid() and status = 'submitted';
  if not found then raise exception 'That application can''t be withdrawn.'; end if;
end $$;

-- Staff approve (which creates the project's page) or decline, with a note the applicant sees.
create function public.decide_fiscal_application(application uuid, decision text, note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare a public.fiscal_applications; base text; candidate text; n int := 1; project uuid;
begin
  if not private.fiscal_staff() then raise exception 'Only the team can review applications.'; end if;
  if decision not in ('approved', 'declined') then raise exception 'Choose approve or decline.'; end if;
  select * into a from public.fiscal_applications x where x.id = application for update;
  if a.id is null then raise exception 'That application isn''t here.'; end if;
  if a.status <> 'submitted' then raise exception 'That application was already decided.'; end if;
  update public.fiscal_applications set status = decision, decision_note = left(btrim(coalesce(note, '')), 1000), decided_by = auth.uid(), decided_at = now() where id = a.id;
  if decision = 'approved' then
    base := nullif(left(trim(both '-' from regexp_replace(lower(a.project_title), '[^a-z0-9]+', '-', 'g')), 70), '');
    base := coalesce(base, 'project');
    candidate := base;
    while exists (select 1 from public.fiscal_projects p where p.slug = candidate) loop
      n := n + 1; candidate := base || '-' || n;
    end loop;
    insert into public.fiscal_projects (application_id, owner_id, slug, title, logline, description, goal_usd)
      values (a.id, a.applicant_id, candidate, a.project_title, a.logline, a.description, a.budget_usd) returning id into project;
  end if;
  perform private.write_audit_about('site', 'Fiscal sponsorship application ' || decision || ': ' || a.project_title, 'fiscal_application', a.id::text);
  return project;
end $$;

-- The owner or staff edit a project's page.
create function public.update_fiscal_project(project uuid, title text, logline text, description text, goal_usd int, published boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.fiscal_projects;
begin
  select * into p from public.fiscal_projects x where x.id = project;
  if p.id is null or not private.fiscal_visible() or (p.owner_id is distinct from auth.uid() and not private.fiscal_staff()) then
    raise exception 'Only the project''s filmmaker or the team can edit this page.';
  end if;
  update public.fiscal_projects set title = btrim(update_fiscal_project.title), logline = btrim(update_fiscal_project.logline),
    description = btrim(coalesce(update_fiscal_project.description, '')), goal_usd = update_fiscal_project.goal_usd,
    published = coalesce(update_fiscal_project.published, true), updated_at = now() where id = p.id;
end $$;

-- The Super Admin's wording. Donations open only on purpose, and only from here.
create function public.save_fiscal_settings(intro text, fee_terms text, donations_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can change these settings.'; end if;
  update public.fiscal_settings set intro = btrim(coalesce(save_fiscal_settings.intro, '')), fee_terms = btrim(save_fiscal_settings.fee_terms),
    donations_on = coalesce(save_fiscal_settings.donations_on, false), updated_at = now() where id;
  perform private.write_audit_about('site', 'Changed the fiscal sponsorship settings', 'fiscal_settings', 'settings', null, jsonb_build_object('donations_on', coalesce(save_fiscal_settings.donations_on, false)));
end $$;

revoke execute on function public.submit_fiscal_application(text, text, text, int, text, boolean, boolean, boolean), public.withdraw_fiscal_application(uuid),
  public.decide_fiscal_application(uuid, text, text), public.update_fiscal_project(uuid, text, text, text, int, boolean), public.save_fiscal_settings(text, text, boolean) from public, anon;
grant execute on function public.submit_fiscal_application(text, text, text, int, text, boolean, boolean, boolean), public.withdraw_fiscal_application(uuid),
  public.decide_fiscal_application(uuid, text, text), public.update_fiscal_project(uuid, text, text, text, int, boolean), public.save_fiscal_settings(text, text, boolean) to authenticated;
