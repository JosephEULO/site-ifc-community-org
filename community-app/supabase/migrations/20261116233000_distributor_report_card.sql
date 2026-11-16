-- Distributor report card (Joey's build queue, 2026-11-16). Members rate the distributors, festivals, sales agents and
-- aggregators they have worked with: stars, transparency, whether they were paid on time, whether they would work with
-- them again, and a short review. It sits in the Resource Library next to a distribution guide the team can edit.
--   * Members only: visitors see nothing. AI accounts (guides, demo people) can't review.
--   * One review per member per company; the author can edit or delete it, and can choose not to show their name to
--     other members (the team still sees who wrote it).
--   * Moderators and the Super Admin hide reviews (with a reason the author sees) and tidy or hide company listings.
-- A switchable module (Admin, Modules): switching it off hides it from members without deleting anything; the Super Admin
-- still sees it to set it up. Nothing here uses a paid service.
-- Rollback: supabase/rollbacks/20261116233000_distributor_report_card.down.sql

insert into public.community_modules (id, enabled) values ('distributor_report_card', true) on conflict (id) do nothing;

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
    union select unnest(array['report_card_company', 'report_card_review', 'report_card_guide'])
  ) x where k ~ '^[a-z_]+$';
  alter table public.audit_log drop constraint if exists audit_log_target_kind_check;
  execute format('alter table public.audit_log add constraint audit_log_target_kind_check check (target_kind = any (%L::text[]))', kinds);
end $$;

create function private.report_card_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.community_modules m where m.id = 'distributor_report_card'), false)
$$;
-- Signed-in members while it's on; the Super Admin always (to set it up while it's off).
create function private.report_card_visible() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin() or (private.report_card_on() and auth.uid() is not null and private.is_active_member(auth.uid()))
$$;
create function private.report_card_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin() or (private.report_card_on() and private.can_moderate())
$$;

-- The distribution guide beside the report card (one row), written by the team.
create table public.report_card_guide (
  id boolean primary key default true check (id),
  body text not null check (char_length(body) <= 20000),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.report_card_guide (id, body) values (true, $guide$## Before you sign anything
- Read the whole agreement, and ask a lawyer who knows entertainment contracts to read it too.
- Know exactly which rights you are giving (territories, platforms, languages) and for how long. Shorter terms are better for a first film.
- Look for a clear end date, and what happens to your film if the company closes or stops paying.

## Money
- Ask for any minimum guarantee or advance in writing, with dates.
- Ask what expenses come out before you are paid, and whether they are capped. Uncapped marketing expenses can eat every dollar.
- Ask how often you get statements and payments (quarterly is common) and whether you can audit their books.

## Festivals
- Check what a festival's entry fee buys: screenings, travel help, industry guests, awards.
- Watch for festivals that exist mostly to collect fees. Ask members here who have played them.

## Ask the community
Read the report card below, and add your own review once you've worked with a company. Honest notes help the next filmmaker.$guide$);
alter table public.report_card_guide enable row level security;
create policy "the guide follows the module" on public.report_card_guide for select using (private.report_card_visible());
grant select on public.report_card_guide to anon, authenticated;
grant select, insert, update, delete on public.report_card_guide to service_role;

create table public.report_card_companies (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 90),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  kind text not null check (kind in ('distributor', 'festival', 'sales_agent', 'aggregator')),
  website text not null default '' check (website = '' or (website ~ '^https?://[^\s]+$' and char_length(website) <= 300)),
  hidden boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index report_card_companies_one_name on public.report_card_companies (lower(btrim(name)), kind);
alter table public.report_card_companies enable row level security;
create policy "listings follow the module" on public.report_card_companies for select
  using (private.report_card_visible() and (not hidden or private.report_card_staff()));
grant select on public.report_card_companies to anon, authenticated;
grant select, insert, update, delete on public.report_card_companies to service_role;

-- Reviews are read only through report_card_company_reviews(), which hides the author's name when they asked.
create table public.report_card_reviews (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.report_card_companies (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  stars int not null check (stars between 1 and 5),
  transparency int not null check (transparency between 1 and 5),
  paid_on_time text not null check (paid_on_time in ('yes', 'late', 'never', 'not_applicable')),
  would_work_again boolean not null,
  body text not null check (char_length(btrim(body)) between 20 and 2000),
  year_worked int check (year_worked is null or year_worked between 1950 and 2100),
  show_name boolean not null default true,
  hidden boolean not null default false,
  hidden_reason text not null default '' check (char_length(hidden_reason) <= 300),
  hidden_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, author_id)
);
create index report_card_reviews_by_company on public.report_card_reviews (company_id, created_at desc);
create index report_card_reviews_by_author on public.report_card_reviews (author_id);
alter table public.report_card_reviews enable row level security;
grant select, insert, update, delete on public.report_card_reviews to service_role;

-- Every listing this viewer may see, with its scores from the reviews members can see (hidden reviews don't count).
create function public.report_card_companies_list()
returns table (id uuid, slug text, name text, kind text, website text, hidden boolean, review_count int, avg_stars numeric,
  avg_transparency numeric, paid_on_time_pct int, would_work_again_pct int, my_review boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.slug, c.name, c.kind, c.website, c.hidden,
    count(r.id)::int,
    round(avg(r.stars), 1),
    round(avg(r.transparency), 1),
    case when count(r.id) filter (where r.paid_on_time <> 'not_applicable') = 0 then null
      else round(100.0 * count(r.id) filter (where r.paid_on_time = 'yes') / count(r.id) filter (where r.paid_on_time <> 'not_applicable'))::int end,
    case when count(r.id) = 0 then null else round(100.0 * count(r.id) filter (where r.would_work_again) / count(r.id))::int end,
    exists (select 1 from public.report_card_reviews m where m.company_id = c.id and m.author_id = auth.uid())
  from public.report_card_companies c
  left join public.report_card_reviews r on r.company_id = c.id and not r.hidden
  where private.report_card_visible() and (not c.hidden or private.report_card_staff())
  group by c.id
  order by count(r.id) desc, c.name
$$;

-- One listing's reviews. Hidden reviews show only to their author and the team; an author who chose not to show their
-- name appears as "A member" to everyone else but the team.
create function public.report_card_company_reviews(company uuid)
returns table (id uuid, stars int, transparency int, paid_on_time text, would_work_again boolean, body text, year_worked int,
  show_name boolean, hidden boolean, hidden_reason text, created_at timestamptz, updated_at timestamptz, mine boolean,
  author_id uuid, author_handle text, author_name text, author_avatar jsonb)
language sql stable security definer set search_path = '' as $$
  select r.id, r.stars, r.transparency, r.paid_on_time, r.would_work_again, r.body, r.year_worked, r.show_name, r.hidden,
    case when r.author_id = auth.uid() or private.report_card_staff() then r.hidden_reason else '' end,
    r.created_at, r.updated_at, r.author_id = auth.uid(),
    case when r.show_name or r.author_id = auth.uid() or private.report_card_staff() then p.id end,
    case when r.show_name or r.author_id = auth.uid() or private.report_card_staff() then p.handle end,
    case when r.show_name or r.author_id = auth.uid() or private.report_card_staff() then p.display_name end,
    case when r.show_name or r.author_id = auth.uid() or private.report_card_staff() then to_jsonb(p.avatar) end
  from public.report_card_reviews r
  join public.report_card_companies c on c.id = r.company_id
  left join public.profiles p on p.id = r.author_id
  where r.company_id = report_card_company_reviews.company and private.report_card_visible()
    and (not c.hidden or private.report_card_staff())
    and (not r.hidden or r.author_id = auth.uid() or private.report_card_staff())
  order by r.author_id = auth.uid() desc, r.created_at desc
$$;

-- A member adds a company to review. The same name and kind returns the listing that's already there.
create function public.add_report_card_company(name text, kind text, website text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare existing uuid; base text; candidate text; n int := 1; id_out uuid; clean text := btrim(coalesce(add_report_card_company.name, ''));
begin
  if auth.uid() is null or not private.is_active_member(auth.uid()) or private.is_ai_account(auth.uid()) then raise exception 'Sign in to add a company.'; end if;
  if not private.report_card_visible() then raise exception 'The report card isn''t open right now.'; end if;
  if char_length(clean) not between 2 and 120 then raise exception 'Give the company a name of 2 to 120 characters.'; end if;
  if add_report_card_company.kind not in ('distributor', 'festival', 'sales_agent', 'aggregator') then raise exception 'Choose what kind of company it is.'; end if;
  select c.id into existing from public.report_card_companies c where lower(btrim(c.name)) = lower(clean) and c.kind = add_report_card_company.kind;
  if existing is not null then return existing; end if;
  if (select count(*) from public.report_card_companies c where c.created_by = auth.uid() and c.created_at > now() - interval '1 day') >= 10 then
    raise exception 'You''ve added ten companies today. Try again tomorrow.';
  end if;
  base := coalesce(nullif(left(trim(both '-' from regexp_replace(lower(clean), '[^a-z0-9]+', '-', 'g')), 80), ''), 'company');
  candidate := base;
  while exists (select 1 from public.report_card_companies c where c.slug = candidate) loop n := n + 1; candidate := base || '-' || n; end loop;
  insert into public.report_card_companies (slug, name, kind, website, created_by)
    values (candidate, clean, add_report_card_company.kind, btrim(coalesce(add_report_card_company.website, '')), auth.uid())
    returning report_card_companies.id into id_out;
  return id_out;
end $$;

-- Writes or updates the member's own review of a company. A hidden review stays hidden after an edit.
create function public.save_report_card_review(company uuid, stars int, transparency int, paid_on_time text, would_work_again boolean,
  body text, year_worked int default null, show_name boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare id_out uuid;
begin
  if auth.uid() is null or not private.is_active_member(auth.uid()) or private.is_ai_account(auth.uid()) then raise exception 'Sign in to write a review.'; end if;
  if not private.report_card_visible() then raise exception 'The report card isn''t open right now.'; end if;
  if not exists (select 1 from public.report_card_companies c where c.id = save_report_card_review.company and (not c.hidden or private.report_card_staff())) then
    raise exception 'That company isn''t listed.';
  end if;
  if save_report_card_review.stars not between 1 and 5 or save_report_card_review.transparency not between 1 and 5 then raise exception 'Give a rating from 1 to 5 stars.'; end if;
  if save_report_card_review.paid_on_time not in ('yes', 'late', 'never', 'not_applicable') then raise exception 'Say whether you were paid on time.'; end if;
  if save_report_card_review.would_work_again is null then raise exception 'Say whether you would work with them again.'; end if;
  if char_length(btrim(coalesce(save_report_card_review.body, ''))) not between 20 and 2000 then raise exception 'Write a review of 20 to 2,000 characters.'; end if;
  insert into public.report_card_reviews as r (company_id, author_id, stars, transparency, paid_on_time, would_work_again, body, year_worked, show_name)
    values (save_report_card_review.company, auth.uid(), save_report_card_review.stars, save_report_card_review.transparency, save_report_card_review.paid_on_time,
      save_report_card_review.would_work_again, btrim(save_report_card_review.body), save_report_card_review.year_worked, coalesce(save_report_card_review.show_name, true))
    on conflict (company_id, author_id) do update set stars = excluded.stars, transparency = excluded.transparency, paid_on_time = excluded.paid_on_time,
      would_work_again = excluded.would_work_again, body = excluded.body, year_worked = excluded.year_worked, show_name = excluded.show_name, updated_at = now()
    returning r.id into id_out;
  return id_out;
end $$;

-- The author deletes their own review; the team can too (logged).
create function public.delete_report_card_review(review uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.report_card_reviews;
begin
  select * into r from public.report_card_reviews x where x.id = review;
  if r.id is null or (r.author_id is distinct from auth.uid() and not private.report_card_staff()) then raise exception 'You can only delete your own review.'; end if;
  delete from public.report_card_reviews where id = r.id;
  if r.author_id is distinct from auth.uid() then
    perform private.write_audit_about('site', 'Deleted a report card review', 'report_card_review', r.id::text);
  end if;
end $$;

-- The team hides a review (the author sees the reason) or shows it again.
create function public.set_report_card_review_hidden(review uuid, hidden boolean, reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.report_card_reviews;
begin
  if not private.report_card_staff() then raise exception 'Only the team can hide reviews.'; end if;
  select * into r from public.report_card_reviews x where x.id = review;
  if r.id is null then raise exception 'That review isn''t here.'; end if;
  update public.report_card_reviews set hidden = coalesce(set_report_card_review_hidden.hidden, false),
    hidden_reason = case when coalesce(set_report_card_review_hidden.hidden, false) then left(btrim(coalesce(reason, '')), 300) else '' end,
    hidden_by = case when coalesce(set_report_card_review_hidden.hidden, false) then auth.uid() end
    where id = r.id;
  perform private.write_audit_about('site', case when coalesce(set_report_card_review_hidden.hidden, false) then 'Hid a report card review' else 'Showed a report card review again' end,
    'report_card_review', r.id::text, null, null, nullif(left(btrim(coalesce(reason, '')), 300), ''));
end $$;

-- The team tidies a listing: its name, kind and website, or hides it (its reviews go with it).
create function public.update_report_card_company(company uuid, name text, kind text, website text, hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.report_card_companies; clean text := btrim(coalesce(update_report_card_company.name, ''));
begin
  if not private.report_card_staff() then raise exception 'Only the team can edit listings.'; end if;
  select * into c from public.report_card_companies x where x.id = company;
  if c.id is null then raise exception 'That company isn''t listed.'; end if;
  if char_length(clean) not between 2 and 120 then raise exception 'Give the company a name of 2 to 120 characters.'; end if;
  if exists (select 1 from public.report_card_companies x where x.id <> c.id and lower(btrim(x.name)) = lower(clean) and x.kind = update_report_card_company.kind) then
    raise exception 'Another listing already has that name.';
  end if;
  update public.report_card_companies set name = clean, kind = update_report_card_company.kind, website = btrim(coalesce(update_report_card_company.website, '')),
    hidden = coalesce(update_report_card_company.hidden, false), updated_at = now() where id = c.id;
  perform private.write_audit_about('site', 'Edited the report card listing ' || clean, 'report_card_company', c.id::text,
    jsonb_build_object('name', c.name, 'kind', c.kind, 'website', c.website, 'hidden', c.hidden),
    jsonb_build_object('name', clean, 'kind', update_report_card_company.kind, 'website', btrim(coalesce(update_report_card_company.website, '')), 'hidden', coalesce(update_report_card_company.hidden, false)));
end $$;

create function public.save_report_card_guide(body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.report_card_staff() then raise exception 'Only the team can edit the distribution guide.'; end if;
  if char_length(coalesce(save_report_card_guide.body, '')) > 20000 then raise exception 'Keep the guide to 20,000 characters.'; end if;
  update public.report_card_guide set body = btrim(coalesce(save_report_card_guide.body, '')), updated_by = auth.uid(), updated_at = now() where id;
  perform private.write_audit_about('site', 'Edited the distribution guide', 'report_card_guide', 'guide');
end $$;

revoke execute on function public.report_card_companies_list(), public.report_card_company_reviews(uuid), public.add_report_card_company(text, text, text),
  public.save_report_card_review(uuid, int, int, text, boolean, text, int, boolean), public.delete_report_card_review(uuid),
  public.set_report_card_review_hidden(uuid, boolean, text), public.update_report_card_company(uuid, text, text, text, boolean),
  public.save_report_card_guide(text) from public, anon;
grant execute on function public.report_card_companies_list(), public.report_card_company_reviews(uuid), public.add_report_card_company(text, text, text),
  public.save_report_card_review(uuid, int, int, text, boolean, text, int, boolean), public.delete_report_card_review(uuid),
  public.set_report_card_review_hidden(uuid, boolean, text), public.update_report_card_company(uuid, text, text, text, boolean),
  public.save_report_card_guide(text) to authenticated;
