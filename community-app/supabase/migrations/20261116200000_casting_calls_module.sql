-- Casting Calls module (Builder 2, 2026-11-16): the Phase 1 casting calls grow into a full module in the Studio look.
--   1. A call lists one to twelve roles (name, kind, age range, gender, notes) instead of a single role name. Existing
--      calls get their one role. role_name stays, always the first role's name, so older screens keep working.
--   2. Union status, kind of production, how auditions work and audition notes (self-tape instructions, sides).
--   3. An applicant picks the role they want when a call has more than one; a role someone applied for can't be
--      taken off the call.
--   4. Saved listings: a private list of casting calls (and, with file 21, jobs) each member keeps for later.
--   5. Staff (moderators and the Super Admin) put calls in the Spotlight, audit-logged.
-- Nothing here changes who may post (Filmmaker tier and up) or apply (Talent tier and up).
-- Rollback: supabase/rollbacks/20261116200000_casting_calls_module.down.sql

-- 1 and 2. The new parts of a call ----------------------------------------------------------------------------------

alter table public.casting_calls
  add column roles jsonb not null default '[]'::jsonb,
  add column union_status text check (union_status in ('non_union', 'sag_aftra', 'union', 'either')),
  add column production_type text check (production_type in ('short', 'feature', 'series', 'commercial', 'music_video', 'web', 'documentary', 'student', 'theater', 'other')),
  add column audition text check (audition in ('self_tape', 'in_person', 'online', 'either')),
  add column audition_notes text not null default '' check (char_length(audition_notes) <= 1000),
  add column featured_at timestamptz,
  add column featured_by uuid references public.profiles (id) on delete set null,
  add constraint roles_are_a_list check (jsonb_typeof(roles) = 'array' and jsonb_array_length(roles) <= 12);

-- Every existing call gets its single role, under the id r1.
update public.casting_calls set roles = jsonb_build_array(jsonb_build_object('id', 'r1', 'name', role_name, 'kind', null, 'ageRange', '', 'gender', '', 'description', ''))
  where roles = '[]'::jsonb;

alter table public.applications add column role_key text check (role_key ~ '^[a-z0-9-]{1,40}$');

-- What's wrong with a list of roles, in the same words as the app (src/core/collab/opportunities.ts).
create function private.casting_roles_problems(roles jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare problems text[] := '{}'; r jsonb; i int := 0; ids text[] := '{}'; label text; name_len int;
begin
  if roles is null or jsonb_typeof(roles) <> 'array' or jsonb_array_length(roles) = 0 then return array['Add at least one role.']; end if;
  if jsonb_array_length(roles) > 12 then problems := problems || 'List up to 12 roles in one call.'::text; end if;
  for r in select value from jsonb_array_elements(roles) loop
    i := i + 1;
    label := 'Role ' || i;
    if jsonb_typeof(r) <> 'object' then problems := problems || (label || ' isn''t readable. Remove it and add it again.'); continue; end if;
    if coalesce(r->>'id', '') !~ '^[a-z0-9-]{1,40}$' or (r->>'id') = any (ids) then problems := problems || (label || ' needs a fresh start: remove it and add it again.'); end if;
    ids := ids || coalesce(r->>'id', '');
    name_len := char_length(btrim(coalesce(r->>'name', '')));
    if name_len < 2 or name_len > 80 then problems := problems || (label || ': give it a name of 2 to 80 characters.'); end if;
    if nullif(r->>'kind', '') is not null and r->>'kind' not in ('lead', 'supporting', 'featured', 'background', 'voice', 'stunt', 'dance', 'host') then
      problems := problems || (label || ': choose the kind of role.');
    end if;
    if char_length(coalesce(r->>'ageRange', '')) > 20 then problems := problems || (label || ': keep the age range short.'); end if;
    if char_length(coalesce(r->>'gender', '')) > 40 then problems := problems || (label || ': keep the gender line short.'); end if;
    if char_length(coalesce(r->>'description', '')) > 500 then problems := problems || (label || ': keep the role notes to 500 characters.'); end if;
  end loop;
  return problems;
end $$;

-- Roles as stored: only the known keys, trimmed.
create function private.clean_casting_roles(roles jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r->>'id', 'name', btrim(r->>'name'), 'kind', nullif(r->>'kind', ''),
      'ageRange', btrim(coalesce(r->>'ageRange', '')), 'gender', btrim(coalesce(r->>'gender', '')), 'description', btrim(coalesce(r->>'description', ''))
    ) order by ord), '[]'::jsonb)
  from jsonb_array_elements(roles) with ordinality as t (r, ord)
$$;

create function private.casting_extra_problems(d jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare problems text[] := '{}';
begin
  if d ? 'roles' then problems := problems || private.casting_roles_problems(d->'roles'); end if;
  if nullif(d->>'unionStatus', '') is not null and d->>'unionStatus' not in ('non_union', 'sag_aftra', 'union', 'either') then problems := problems || 'Choose the union status.'::text; end if;
  if nullif(d->>'productionType', '') is not null and d->>'productionType' not in ('short', 'feature', 'series', 'commercial', 'music_video', 'web', 'documentary', 'student', 'theater', 'other') then
    problems := problems || 'Choose the kind of production.'::text;
  end if;
  if nullif(d->>'audition', '') is not null and d->>'audition' not in ('self_tape', 'in_person', 'online', 'either') then problems := problems || 'Choose how auditions work.'::text; end if;
  if char_length(coalesce(d->>'auditionNotes', '')) > 1000 then problems := problems || 'Keep the audition notes to 1000 characters.'::text; end if;
  return problems;
end $$;

-- Saving a call: the earlier rules (staff edits logged, Filmmaker tier to post) plus the new parts. A part the app
-- doesn't send keeps its value, so an older screen saving a call doesn't wipe its roles.
create or replace function public.save_casting_call(call uuid, d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); project uuid := private.try_uuid(d->>'projectId'); c public.casting_calls; n public.casting_calls; id uuid;
  new_roles jsonb; has_roles boolean := d ? 'roles' and jsonb_typeof(d->'roles') = 'array';
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if has_roles then
    new_roles := private.clean_casting_roles(d->'roles');
    -- The first role names the call, for the role_name column and the older checks.
    d := d || jsonb_build_object('roleName', coalesce(new_roles->0->>'name', ''));
  end if;
  perform private.raise_problems(private.posting_problems('casting', d) || private.casting_extra_problems(d));
  if call is null then
    if not private.meets_tier('filmmaker') then raise exception 'Posting casting calls starts at the Filmmaker tier.'; end if;
    if project is not null and not private.owns_project(project) then raise exception 'You can only add casting calls to your own projects.'; end if;
    insert into public.casting_calls (project_id, title, role_name, description, paid, pay, shoot_dates, location, remote, apply_by,
      roles, union_status, production_type, audition, audition_notes)
    values (project, btrim(d->>'title'), btrim(d->>'roleName'), btrim(d->>'description'), coalesce((d->>'paid')::boolean, false),
      case when coalesce((d->>'paid')::boolean, false) then left(btrim(coalesce(d->>'pay', '')), 120) else '' end,
      left(btrim(coalesce(d->>'shootDates', '')), 120), left(btrim(coalesce(d->>'location', '')), 100),
      coalesce((d->>'remote')::boolean, false), (d->>'applyBy')::date,
      coalesce(new_roles, jsonb_build_array(jsonb_build_object('id', 'r1', 'name', btrim(d->>'roleName'), 'kind', null, 'ageRange', '', 'gender', '', 'description', ''))),
      nullif(d->>'unionStatus', ''), nullif(d->>'productionType', ''), nullif(d->>'audition', ''), btrim(coalesce(d->>'auditionNotes', '')))
    returning casting_calls.id into id;
    return id;
  end if;
  select * into c from public.casting_calls x where x.id = call;
  if c.id is null or (c.created_by is distinct from me and not private.can_moderate()) then raise exception 'That casting call isn''t yours to edit.'; end if;
  if has_roles and exists (select 1 from public.applications a where a.casting_call_id = call and a.status <> 'withdrawn' and a.role_key is not null
      and not exists (select 1 from jsonb_array_elements(new_roles) x where x->>'id' = a.role_key)) then
    raise exception 'Someone applied for a role you took off. Close that role in its notes instead.';
  end if;
  update public.casting_calls set title = btrim(d->>'title'), role_name = btrim(d->>'roleName'), description = btrim(d->>'description'),
    paid = coalesce((d->>'paid')::boolean, false),
    pay = case when coalesce((d->>'paid')::boolean, false) then left(btrim(coalesce(d->>'pay', '')), 120) else '' end,
    shoot_dates = left(btrim(coalesce(d->>'shootDates', '')), 120),
    location = left(btrim(coalesce(d->>'location', '')), 100), remote = coalesce((d->>'remote')::boolean, false), apply_by = (d->>'applyBy')::date,
    status = case when d->>'status' in ('open', 'closed') then d->>'status' else status end,
    roles = case when has_roles then new_roles
      else jsonb_build_array(coalesce(roles->0, '{}'::jsonb) || jsonb_build_object('id', coalesce(roles->0->>'id', 'r1'), 'name', btrim(d->>'roleName'))) || (case when jsonb_array_length(roles) > 1 then roles - 0 else '[]'::jsonb end) end,
    union_status = case when d ? 'unionStatus' then nullif(d->>'unionStatus', '') else union_status end,
    production_type = case when d ? 'productionType' then nullif(d->>'productionType', '') else production_type end,
    audition = case when d ? 'audition' then nullif(d->>'audition', '') else audition end,
    audition_notes = case when d ? 'auditionNotes' then btrim(coalesce(d->>'auditionNotes', '')) else audition_notes end,
    updated_at = now()
  where casting_calls.id = call returning * into n;
  -- A moderator's or the Super Admin's edit to someone else's casting call is logged (Joey, 2026-11-14).
  if c.created_by is distinct from me then perform private.log_staff_edit('casting_call', call, 'Edited the casting call ' || c.title, to_jsonb(c), to_jsonb(n)); end if;
  return call;
end $$;

-- 3. Applying for one role ------------------------------------------------------------------------------------------

drop function public.apply(uuid, uuid, text, text);
create function public.apply(call uuid, job uuid, message text, link text, role text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); poster uuid; status text; closes date; id uuid; words text := btrim(coalesce(message, '')); url text := nullif(btrim(coalesce(link, '')), '');
  call_roles jsonb; picked text := nullif(btrim(coalesce(role, '')), '');
begin
  if me is null then raise exception 'Sign in to apply.'; end if;
  if (call is null) = (job is null) then raise exception 'Apply to one casting call or job at a time.'; end if;
  if call is not null then
    if not private.meets_tier('talent') then raise exception 'Applying to casting calls starts at the Talent tier.'; end if;
    select c.created_by, c.status, c.apply_by, c.roles into poster, status, closes, call_roles from public.casting_calls c where c.id = call;
    if url is not null and not private.is_reel_link(url) then raise exception 'Add a YouTube or Vimeo link to your reel, or leave it empty.'; end if;
  else
    if private.module_access_for(me, 'jobs') = 'locked' then raise exception 'The Job board isn''t part of your membership.'; end if;
    select j.created_by, case when j.status = 'open' then 'open' else 'closed' end, j.apply_by into poster, status, closes from public.jobs j where j.id = job;
    if url is not null and (url !~ '^https://[^\s/@]+\.[^\s/@]+(/\S*)?$' or char_length(url) > 300) then raise exception 'Add a link that starts with https://, or leave it empty.'; end if;
    picked := null;
  end if;
  if status is null then raise exception 'That listing isn''t here.'; end if;
  if poster = me then raise exception 'That''s your own listing.'; end if;
  if status <> 'open' or (closes is not null and closes < current_date) then raise exception 'Applications are closed.'; end if;
  -- A call with more than one role asks which one; a single-role call takes its role.
  if call is not null then
    if picked is not null then
      if not exists (select 1 from jsonb_array_elements(coalesce(call_roles, '[]'::jsonb)) x where x->>'id' = picked) then raise exception 'Pick one of the roles in this call.'; end if;
    elsif jsonb_array_length(coalesce(call_roles, '[]'::jsonb)) > 1 then raise exception 'Pick the role you''re applying for.';
    else picked := call_roles->0->>'id';
    end if;
  end if;
  if char_length(words) < 10 then raise exception 'Write a few words about why you''re right for it (10 characters or more).'; end if;
  if char_length(words) > 1500 then raise exception 'Keep your note to 1,500 characters.'; end if;
  if exists (select 1 from public.applications a where a.applicant_id = me and a.casting_call_id is not distinct from call and a.job_id is not distinct from job) then
    raise exception 'You already applied.';
  end if;
  if (select count(*) from public.applications a where a.applicant_id = me and a.created_at > now() - interval '1 day') >= 30 then
    raise exception 'You''ve sent 30 applications today. Try again tomorrow.';
  end if;
  insert into public.applications (casting_call_id, job_id, applicant_id, message, link, role_key) values (call, job, me, words, url, picked) returning applications.id into id;
  perform private.notify_link(poster, 'application', me, case when call is not null then '/casting/' || call::text else '/jobs/' || job::text end);
  return id;
end $$;

-- 4. Saved listings -------------------------------------------------------------------------------------------------

create table public.saved_listings (
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  casting_call_id uuid references public.casting_calls (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint one_listing check ((casting_call_id is null) <> (job_id is null))
);
create unique index saved_listings_call on public.saved_listings (owner_id, casting_call_id) where casting_call_id is not null;
create unique index saved_listings_job on public.saved_listings (owner_id, job_id) where job_id is not null;
alter table public.saved_listings enable row level security;
create policy "members read only their own saved listings" on public.saved_listings for select using (owner_id = auth.uid());
revoke all on public.saved_listings from anon, authenticated, service_role;
grant select on public.saved_listings to authenticated;
grant select, insert, update, delete on public.saved_listings to service_role;

create function public.toggle_saved_listing(call uuid, job uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in to save listings.'; end if;
  if (call is null) = (job is null) then raise exception 'Save one casting call or job at a time.'; end if;
  -- Only something this member may see can be saved.
  if call is not null and not exists (select 1 from public.casting_calls c where c.id = call
      and private.module_access_for(me, 'projects') <> 'locked' and not private.is_trashed_profile(c.created_by)) then
    raise exception 'That listing isn''t here.';
  end if;
  if job is not null and not exists (select 1 from public.jobs j where j.id = job
      and private.module_access_for(me, 'jobs') <> 'locked' and not private.is_trashed_profile(j.created_by)) then
    raise exception 'That listing isn''t here.';
  end if;
  delete from public.saved_listings s where s.owner_id = me and s.casting_call_id is not distinct from call and s.job_id is not distinct from job;
  if found then return false; end if;
  insert into public.saved_listings (owner_id, casting_call_id, job_id) values (me, call, job);
  return true;
end $$;

-- A deleted account's saved list goes with it.
create function private.forget_saved_listings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then delete from public.saved_listings where owner_id = new.id; end if;
  return new;
end $$;
create trigger forget_saved_listings after update of deleted_at on public.profiles for each row execute function private.forget_saved_listings();

-- 5. The Spotlight --------------------------------------------------------------------------------------------------

-- Casting calls only for now; file 21 (Job Board module) adds jobs.
create function public.set_listing_featured(call uuid, job uuid, featured boolean) returns void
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

revoke execute on function private.casting_roles_problems(jsonb), private.clean_casting_roles(jsonb), private.casting_extra_problems(jsonb), private.forget_saved_listings()
  from public, anon, authenticated;
revoke execute on function public.apply(uuid, uuid, text, text, text), public.toggle_saved_listing(uuid, uuid), public.set_listing_featured(uuid, uuid, boolean) from public, anon;
grant execute on function public.apply(uuid, uuid, text, text, text), public.toggle_saved_listing(uuid, uuid), public.set_listing_featured(uuid, uuid, boolean) to authenticated;
