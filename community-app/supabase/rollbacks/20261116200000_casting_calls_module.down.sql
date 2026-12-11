-- Undo 20261116200000_casting_calls_module. Casting calls go back to a single role name (the first role's); the extra
-- roles, union status, production type, audition details, Spotlight picks, saved listings and each application's
-- chosen role are dropped. apply() and save_casting_call() go back to their earlier versions.
drop trigger forget_saved_listings on public.profiles;
drop function private.forget_saved_listings();
drop function public.toggle_saved_listing(uuid, uuid);
drop function public.set_listing_featured(uuid, uuid, boolean);
drop table public.saved_listings;

drop function public.apply(uuid, uuid, text, text, text);
create function public.apply(call uuid, job uuid, message text, link text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); poster uuid; status text; closes date; id uuid; words text := btrim(coalesce(message, '')); url text := nullif(btrim(coalesce(link, '')), '');
begin
  if me is null then raise exception 'Sign in to apply.'; end if;
  if (call is null) = (job is null) then raise exception 'Apply to one casting call or job at a time.'; end if;
  if call is not null then
    if not private.meets_tier('talent') then raise exception 'Applying to casting calls starts at the Talent tier.'; end if;
    select c.created_by, c.status, c.apply_by into poster, status, closes from public.casting_calls c where c.id = call;
    if url is not null and not private.is_reel_link(url) then raise exception 'Add a YouTube or Vimeo link to your reel, or leave it empty.'; end if;
  else
    if private.module_access_for(me, 'jobs') = 'locked' then raise exception 'The Job board isn''t part of your membership.'; end if;
    select j.created_by, case when j.status = 'open' then 'open' else 'closed' end, j.apply_by into poster, status, closes from public.jobs j where j.id = job;
    if url is not null and (url !~ '^https://[^\s/@]+\.[^\s/@]+(/\S*)?$' or char_length(url) > 300) then raise exception 'Add a link that starts with https://, or leave it empty.'; end if;
  end if;
  if status is null then raise exception 'That listing isn''t here.'; end if;
  if poster = me then raise exception 'That''s your own listing.'; end if;
  if status <> 'open' or (closes is not null and closes < current_date) then raise exception 'Applications are closed.'; end if;
  if char_length(words) < 10 then raise exception 'Write a few words about why you''re right for it (10 characters or more).'; end if;
  if char_length(words) > 1500 then raise exception 'Keep your note to 1,500 characters.'; end if;
  if exists (select 1 from public.applications a where a.applicant_id = me and a.casting_call_id is not distinct from call and a.job_id is not distinct from job) then
    raise exception 'You already applied.';
  end if;
  if (select count(*) from public.applications a where a.applicant_id = me and a.created_at > now() - interval '1 day') >= 30 then
    raise exception 'You''ve sent 30 applications today. Try again tomorrow.';
  end if;
  insert into public.applications (casting_call_id, job_id, applicant_id, message, link) values (call, job, me, words, url) returning applications.id into id;
  perform private.notify_link(poster, 'application', me, case when call is not null then '/casting/' || call::text else '/jobs/' || job::text end);
  return id;
end $$;

revoke execute on function public.apply(uuid, uuid, text, text) from public, anon;
grant execute on function public.apply(uuid, uuid, text, text) to authenticated;

CREATE OR REPLACE FUNCTION public.save_casting_call(call uuid, d jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare me uuid := auth.uid(); project uuid := private.try_uuid(d->>'projectId'); c public.casting_calls; n public.casting_calls; id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  perform private.raise_problems(private.posting_problems('casting', d));
  if call is null then
    if not private.meets_tier('filmmaker') then raise exception 'Posting casting calls starts at the Filmmaker tier.'; end if;
    if project is not null and not private.owns_project(project) then raise exception 'You can only add casting calls to your own projects.'; end if;
    insert into public.casting_calls (project_id, title, role_name, description, paid, pay, shoot_dates, location, remote, apply_by)
    values (project, btrim(d->>'title'), btrim(d->>'roleName'), btrim(d->>'description'), coalesce((d->>'paid')::boolean, false),
      left(btrim(coalesce(d->>'pay', '')), 120), left(btrim(coalesce(d->>'shootDates', '')), 120), left(btrim(coalesce(d->>'location', '')), 100),
      coalesce((d->>'remote')::boolean, false), (d->>'applyBy')::date)
    returning casting_calls.id into id;
    return id;
  end if;
  select * into c from public.casting_calls x where x.id = call;
  if c.id is null or (c.created_by is distinct from me and not private.can_moderate()) then raise exception 'That casting call isn''t yours to edit.'; end if;
  update public.casting_calls set title = btrim(d->>'title'), role_name = btrim(d->>'roleName'), description = btrim(d->>'description'),
    paid = coalesce((d->>'paid')::boolean, false), pay = left(btrim(coalesce(d->>'pay', '')), 120), shoot_dates = left(btrim(coalesce(d->>'shootDates', '')), 120),
    location = left(btrim(coalesce(d->>'location', '')), 100), remote = coalesce((d->>'remote')::boolean, false), apply_by = (d->>'applyBy')::date,
    status = case when d->>'status' in ('open', 'closed') then d->>'status' else status end, updated_at = now()
  where casting_calls.id = call returning * into n;
  -- A moderator's or the Super Admin's edit to someone else's casting call is logged (Joey, 2026-11-14).
  if c.created_by is distinct from me then perform private.log_staff_edit('casting_call', call, 'Edited the casting call ' || c.title, to_jsonb(c), to_jsonb(n)); end if;
  return call;
end $$;

drop function private.casting_extra_problems(jsonb);
drop function private.clean_casting_roles(jsonb);
drop function private.casting_roles_problems(jsonb);

alter table public.applications drop column role_key;
alter table public.casting_calls drop constraint roles_are_a_list,
  drop column roles, drop column union_status, drop column production_type, drop column audition, drop column audition_notes,
  drop column featured_at, drop column featured_by;
