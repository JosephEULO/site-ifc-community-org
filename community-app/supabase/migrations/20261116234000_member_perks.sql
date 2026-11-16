-- Member perks (Joey's build queue, 2026-11-16). The team lists perks for members: local business and gear discounts,
-- members-only screenings, software deals. Each perk has a code, a link, or both.
--   * Members only: visitors see nothing. Expired or unpublished perks show only to the team.
--   * Moderators and the Super Admin add, edit and remove perks (logged).
-- A switchable module (Admin, Modules): switching it off hides it from members without deleting anything; the Super Admin
-- still sees it to set it up. Nothing here uses a paid service.
-- Rollback: supabase/rollbacks/20261116234000_member_perks.down.sql

insert into public.community_modules (id, enabled) values ('member_perks', true) on conflict (id) do nothing;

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
    union select 'member_perk'
  ) x where k ~ '^[a-z_]+$';
  alter table public.audit_log drop constraint if exists audit_log_target_kind_check;
  execute format('alter table public.audit_log add constraint audit_log_target_kind_check check (target_kind = any (%L::text[]))', kinds);
end $$;

create function private.perks_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.community_modules m where m.id = 'member_perks'), false)
$$;
create function private.perks_visible() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin() or (private.perks_on() and auth.uid() is not null and private.is_active_member(auth.uid()))
$$;
create function private.perks_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin() or (private.perks_on() and private.can_moderate())
$$;

create table public.member_perks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  partner text not null check (char_length(btrim(partner)) between 2 and 120),
  kind text not null check (kind in ('local_business', 'gear', 'screening', 'software', 'other')),
  description text not null default '' check (char_length(description) <= 2000),
  code text not null default '' check (char_length(code) <= 60),
  link text not null default '' check (link = '' or (link ~ '^https?://[^\s]+$' and char_length(link) <= 500)),
  location text not null default '' check (char_length(location) <= 120),
  expires_on date,
  published boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (code <> '' or link <> '')
);
create index member_perks_newest on public.member_perks (created_at desc);
alter table public.member_perks enable row level security;
create policy "members see live perks; the team sees all" on public.member_perks for select
  using (private.perks_visible() and ((published and (expires_on is null or expires_on >= current_date)) or private.perks_staff()));
grant select on public.member_perks to anon, authenticated;
grant select, insert, update, delete on public.member_perks to service_role;

-- Adds a perk (perk is null) or edits one. Only the team.
create function public.save_member_perk(perk uuid, title text, partner text, kind text, description text, code text, link text,
  location text, expires_on date, published boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare id_out uuid; c text := btrim(coalesce(save_member_perk.code, '')); l text := btrim(coalesce(save_member_perk.link, ''));
begin
  if not private.perks_staff() then raise exception 'Only the team can add or change perks.'; end if;
  if char_length(btrim(coalesce(save_member_perk.title, ''))) not between 3 and 120 then raise exception 'Give the perk a title of 3 to 120 characters.'; end if;
  if char_length(btrim(coalesce(save_member_perk.partner, ''))) not between 2 and 120 then raise exception 'Name the business or partner (2 to 120 characters).'; end if;
  if save_member_perk.kind not in ('local_business', 'gear', 'screening', 'software', 'other') then raise exception 'Choose what kind of perk it is.'; end if;
  if c = '' and l = '' then raise exception 'Add a code, a link, or both.'; end if;
  if l <> '' and l !~ '^https?://[^\s]+$' then raise exception 'Enter the link as a full address starting with https://'; end if;
  if save_member_perk.perk is null then
    insert into public.member_perks (title, partner, kind, description, code, link, location, expires_on, published, created_by)
      values (btrim(save_member_perk.title), btrim(save_member_perk.partner), save_member_perk.kind, btrim(coalesce(save_member_perk.description, '')), c, l,
        btrim(coalesce(save_member_perk.location, '')), save_member_perk.expires_on, coalesce(save_member_perk.published, true), auth.uid())
      returning member_perks.id into id_out;
    perform private.write_audit_about('site', 'Added the perk ' || btrim(save_member_perk.title), 'member_perk', id_out::text);
  else
    update public.member_perks set title = btrim(save_member_perk.title), partner = btrim(save_member_perk.partner), kind = save_member_perk.kind,
      description = btrim(coalesce(save_member_perk.description, '')), code = c, link = l, location = btrim(coalesce(save_member_perk.location, '')),
      expires_on = save_member_perk.expires_on, published = coalesce(save_member_perk.published, true), updated_at = now()
      where member_perks.id = save_member_perk.perk returning member_perks.id into id_out;
    if id_out is null then raise exception 'That perk isn''t here.'; end if;
    perform private.write_audit_about('site', 'Edited the perk ' || btrim(save_member_perk.title), 'member_perk', id_out::text);
  end if;
  return id_out;
end $$;

create function public.delete_member_perk(perk uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if not private.perks_staff() then raise exception 'Only the team can remove perks.'; end if;
  delete from public.member_perks where id = perk returning title into t;
  if t is null then raise exception 'That perk isn''t here.'; end if;
  perform private.write_audit_about('site', 'Removed the perk ' || t, 'member_perk', perk::text);
end $$;

revoke execute on function public.save_member_perk(uuid, text, text, text, text, text, text, text, date, boolean), public.delete_member_perk(uuid) from public, anon;
grant execute on function public.save_member_perk(uuid, text, text, text, text, text, text, text, date, boolean), public.delete_member_perk(uuid) to authenticated;
