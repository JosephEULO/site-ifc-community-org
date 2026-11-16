-- Undo 20261116210000_job_board_module. Jobs lose the number of positions, experience level, pay type, union status and
-- Spotlight picks; save_job() goes back to its staff-edits version and the Spotlight back to casting calls only.
create or replace function public.set_listing_featured(call uuid, job uuid, featured boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if not private.can_moderate() then raise exception 'Only the team can choose the Spotlight.'; end if;
  if call is null or job is not null then raise exception 'Choose a casting call.'; end if;
  update public.casting_calls c set featured_at = case when featured then coalesce(c.featured_at, now()) end, featured_by = case when featured then auth.uid() end
    where c.id = call returning c.title into t;
  if t is null then raise exception 'That casting call isn''t here.'; end if;
  perform private.write_audit_about('content', case when featured then 'Put the casting call ' || t || ' in the Spotlight' else 'Took the casting call ' || t || ' out of the Spotlight' end, 'casting_call', call::text);
end $$;

CREATE OR REPLACE FUNCTION public.save_job(job uuid, d jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare me uuid := auth.uid(); j public.jobs; n public.jobs; id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  perform private.raise_problems(private.posting_problems('job', d));
  if job is null then
    if not private.meets_tier('filmmaker') then raise exception 'Posting on the Job board starts at the Filmmaker tier.'; end if;
    insert into public.jobs (title, kind, department, rate, dates, location, remote, description, apply_by)
    values (btrim(d->>'title'), d->>'kind', left(btrim(coalesce(d->>'department', '')), 60), btrim(d->>'rate'), left(btrim(coalesce(d->>'dates', '')), 120),
      left(btrim(coalesce(d->>'location', '')), 100), coalesce((d->>'remote')::boolean, false), btrim(d->>'description'), (d->>'applyBy')::date)
    returning jobs.id into id;
    return id;
  end if;
  select * into j from public.jobs x where x.id = job;
  if j.id is null or (j.created_by is distinct from me and not private.can_moderate()) then raise exception 'That job isn''t yours to edit.'; end if;
  update public.jobs set title = btrim(d->>'title'), kind = d->>'kind', department = left(btrim(coalesce(d->>'department', '')), 60), rate = btrim(d->>'rate'),
    dates = left(btrim(coalesce(d->>'dates', '')), 120), location = left(btrim(coalesce(d->>'location', '')), 100), remote = coalesce((d->>'remote')::boolean, false),
    description = btrim(d->>'description'), apply_by = (d->>'applyBy')::date,
    status = case when d->>'status' in ('open', 'filled', 'closed') then d->>'status' else status end, updated_at = now()
  where jobs.id = job returning * into n;
  if j.created_by is distinct from me then perform private.log_staff_edit('job', job, 'Edited the job ' || j.title, to_jsonb(j), to_jsonb(n)); end if;
  return job;
end $$;

drop function private.job_extra_problems(jsonb);
alter table public.jobs drop column positions, drop column experience, drop column pay_type, drop column union_status, drop column featured_at, drop column featured_by;
