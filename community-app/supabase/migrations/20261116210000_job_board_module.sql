-- Job Board module (Builder 2, 2026-11-16): the Phase 1 Job board grows into a full module in the Studio look.
--   1. How many people a post hires (1 to 50), the experience it wants, how it pays (day rate, hourly, weekly, flat
--      fee, salary) and its union status. The rate itself stays required, and unpaid wording is still refused.
--   2. Staff (moderators and the Super Admin) put jobs in the Spotlight too, audit-logged.
-- Saved jobs use the saved_listings table from file 20, so file 20 runs first. Nothing here changes who may post
-- (Filmmaker tier and up) or apply (any member whose plan includes the Job board).
-- Rollback: supabase/rollbacks/20261116210000_job_board_module.down.sql

alter table public.jobs
  add column positions int not null default 1 check (positions between 1 and 50),
  add column experience text check (experience in ('entry', 'mid', 'senior', 'any')),
  add column pay_type text check (pay_type in ('day', 'hourly', 'weekly', 'flat', 'salary')),
  add column union_status text check (union_status in ('non_union', 'sag_aftra', 'union', 'either')),
  add column featured_at timestamptz,
  add column featured_by uuid references public.profiles (id) on delete set null;

-- The new parts, in the same words as the app (src/core/collab/mockCollab.ts, jobProblems).
create function private.job_extra_problems(d jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare problems text[] := '{}';
begin
  if d ? 'positions' and not (case when jsonb_typeof(d->'positions') = 'number' and (d->>'positions') ~ '^\d{1,3}$' then (d->>'positions')::int between 1 and 50 else false end) then
    problems := problems || 'Hire for 1 to 50 people in one post.'::text;
  end if;
  if nullif(d->>'experience', '') is not null and d->>'experience' not in ('entry', 'mid', 'senior', 'any') then problems := problems || 'Choose the experience level.'::text; end if;
  if nullif(d->>'payType', '') is not null and d->>'payType' not in ('day', 'hourly', 'weekly', 'flat', 'salary') then problems := problems || 'Choose how it pays.'::text; end if;
  if nullif(d->>'unionStatus', '') is not null and d->>'unionStatus' not in ('non_union', 'sag_aftra', 'union', 'either') then problems := problems || 'Choose the union status.'::text; end if;
  return problems;
end $$;

-- Saving a job: the earlier rules (staff edits logged, Filmmaker tier to post, every job says what it pays) plus the
-- new parts. A part the app doesn't send keeps its value.
create or replace function public.save_job(job uuid, d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); j public.jobs; n public.jobs; id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  perform private.raise_problems(private.posting_problems('job', d) || private.job_extra_problems(d));
  if job is null then
    if not private.meets_tier('filmmaker') then raise exception 'Posting on the Job board starts at the Filmmaker tier.'; end if;
    insert into public.jobs (title, kind, department, rate, dates, location, remote, description, apply_by, positions, experience, pay_type, union_status)
    values (btrim(d->>'title'), d->>'kind', left(btrim(coalesce(d->>'department', '')), 60), btrim(d->>'rate'), left(btrim(coalesce(d->>'dates', '')), 120),
      left(btrim(coalesce(d->>'location', '')), 100), coalesce((d->>'remote')::boolean, false), btrim(d->>'description'), (d->>'applyBy')::date,
      coalesce((d->>'positions')::int, 1), nullif(d->>'experience', ''), nullif(d->>'payType', ''), nullif(d->>'unionStatus', ''))
    returning jobs.id into id;
    return id;
  end if;
  select * into j from public.jobs x where x.id = job;
  if j.id is null or (j.created_by is distinct from me and not private.can_moderate()) then raise exception 'That job isn''t yours to edit.'; end if;
  update public.jobs set title = btrim(d->>'title'), kind = d->>'kind', department = left(btrim(coalesce(d->>'department', '')), 60), rate = btrim(d->>'rate'),
    dates = left(btrim(coalesce(d->>'dates', '')), 120), location = left(btrim(coalesce(d->>'location', '')), 100), remote = coalesce((d->>'remote')::boolean, false),
    description = btrim(d->>'description'), apply_by = (d->>'applyBy')::date,
    status = case when d->>'status' in ('open', 'filled', 'closed') then d->>'status' else status end,
    positions = case when d ? 'positions' then (d->>'positions')::int else positions end,
    experience = case when d ? 'experience' then nullif(d->>'experience', '') else experience end,
    pay_type = case when d ? 'payType' then nullif(d->>'payType', '') else pay_type end,
    union_status = case when d ? 'unionStatus' then nullif(d->>'unionStatus', '') else union_status end,
    updated_at = now()
  where jobs.id = job returning * into n;
  if j.created_by is distinct from me then perform private.log_staff_edit('job', job, 'Edited the job ' || j.title, to_jsonb(j), to_jsonb(n)); end if;
  return job;
end $$;

-- The Spotlight, now for jobs as well as casting calls.
create or replace function public.set_listing_featured(call uuid, job uuid, featured boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if not private.can_moderate() then raise exception 'Only the team can choose the Spotlight.'; end if;
  if (call is null) = (job is null) then raise exception 'Choose one casting call or job.'; end if;
  if call is not null then
    update public.casting_calls c set featured_at = case when featured then coalesce(c.featured_at, now()) end, featured_by = case when featured then auth.uid() end
      where c.id = call returning c.title into t;
    if t is null then raise exception 'That casting call isn''t here.'; end if;
    perform private.write_audit_about('content', case when featured then 'Put the casting call ' || t || ' in the Spotlight' else 'Took the casting call ' || t || ' out of the Spotlight' end, 'casting_call', call::text);
  else
    update public.jobs x set featured_at = case when featured then coalesce(x.featured_at, now()) end, featured_by = case when featured then auth.uid() end
      where x.id = job returning x.title into t;
    if t is null then raise exception 'That job isn''t here.'; end if;
    perform private.write_audit_about('content', case when featured then 'Put the job ' || t || ' in the Spotlight' else 'Took the job ' || t || ' out of the Spotlight' end, 'job', job::text);
  end if;
end $$;

revoke execute on function private.job_extra_problems(jsonb) from public, anon, authenticated;
