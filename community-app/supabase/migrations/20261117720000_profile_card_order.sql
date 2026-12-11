-- Joey, Nov 16 ("Yes, draggable"): members drag the cards on their profile's Overview into the order they want, and
-- everyone who views the profile sees that order. This is the Studio profile's Overview (About, Featured work, Recent
-- projects in the main column; At a glance, Roles and skills, Links in the side column); the classic profile's sections
-- already had their order (20261114170000_profile_layout.sql). The member, moderators and the Super Admin change it
-- through save_profile_card_order(), and a staff change goes in the Audit log, like other profile edits. An empty order
-- means the usual one ("Reset to default"). Safe to run more than once.

create or replace function private.profile_card_order_ok(cards jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select cards = '{}'::jsonb or (
    jsonb_typeof(cards) = 'object'
    and (select count(*) from jsonb_object_keys(cards)) = 2
    and jsonb_typeof(cards->'main') = 'array' and jsonb_typeof(cards->'side') = 'array'
    and (select coalesce(array_agg(x order by x), '{}') from (
          select jsonb_array_elements_text(cards->'main') x union all select jsonb_array_elements_text(cards->'side')) all_ids)
        = array['about', 'glance', 'links', 'projects', 'roles', 'work'])
$$;

alter table public.profiles add column if not exists card_order jsonb not null default '{}'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_card_order_valid' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_card_order_valid check (private.profile_card_order_ok(card_order));
  end if;
end $$;
-- A new profiles column needs its read grant (file 46).
select private.grant_profile_columns();

create or replace function public.save_profile_card_order(member uuid, cards jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare old public.profiles;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into old from public.profiles p where p.id = member and p.deleted_at is null;
  if old.id is null then raise exception 'Profile not found.'; end if;
  if not private.can_edit_profile(member) then raise exception 'You can only arrange your own profile.'; end if;
  if cards is null or not private.profile_card_order_ok(cards) then raise exception 'Every card has to appear once. Reload and try again.'; end if;
  if old.card_order = cards then return; end if;
  update public.profiles p set card_order = save_profile_card_order.cards where p.id = member;
  if member <> auth.uid() then
    perform private.write_audit_about('member', 'Edited ' || old.display_name || '''s profile', 'member', member::text,
      jsonb_build_object('card_order', old.card_order), jsonb_build_object('card_order', cards), 'Changed the card order');
  end if;
end $$;
revoke execute on function public.save_profile_card_order(uuid, jsonb) from public, anon;
grant execute on function public.save_profile_card_order(uuid, jsonb) to authenticated;

-- The profile page carries the order to whoever sees the full profile, next to the classic layout.
do $$
declare
  body text := pg_get_functiondef('public.profile_page(text)'::regprocedure);
  anchor text := '''layout'', p.layout,';
begin
  if position('''card_order'', p.card_order,' in body) > 0 then return; end if;
  if position(anchor in body) = 0 then raise exception 'File 63: profile_page has changed; ask the builder before running this file.'; end if;
  execute replace(body, anchor, anchor || ' ''card_order'', p.card_order,');
end $$;
