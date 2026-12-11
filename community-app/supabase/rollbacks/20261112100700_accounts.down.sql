-- Undo 20261112100700_accounts.sql. Settings, setup progress, held handles and deletion requests are
-- dropped; profiles, roles and everything else stay. Accounts deleted while this was in place stay
-- anonymised.
drop function if exists public.export_my_data(), public.request_account_deletion(text), public.can_tag_member(uuid),
  public.save_onboarding_step(text, jsonb, boolean), public.get_onboarding(), public.save_profile(jsonb, uuid),
  public.resolve_handle(text), public.change_handle(text, uuid);

drop trigger if exists refuse_deleted_account on public.posts;
drop trigger if exists refuse_deleted_account on public.comments;
drop trigger if exists refuse_deleted_account on public.reactions;
drop trigger if exists refuse_deleted_account on public.space_members;
drop trigger if exists refuse_deleted_account on public.profile_roles;
drop trigger if exists refuse_deleted_account on public.profile_reels;
drop trigger if exists refuse_deleted_account on public.events;
drop trigger if exists refuse_deleted_account on public.projects;
drop trigger if exists check_profile_role_order on public.profile_roles;
drop trigger if exists guard_profile_role on public.profile_roles;
drop table if exists public.account_deletions;
drop table if exists public.account_settings;

-- The milestone 1 sign-up step and profile guard come back.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  name text := left(coalesce(nullif(btrim(meta->>'display_name'), ''), split_part(coalesce(new.email, 'member'), '@', 1)), 80);
  base text := left(coalesce(nullif(regexp_replace(lower(coalesce(meta->>'handle', name)), '[^a-z0-9]', '', 'g'), ''), 'member'), 30);
  candidate text;
  n int := 1;
begin
  if char_length(base) < 3 then base := rpad(base, 3, '0'); end if;
  candidate := base;
  while exists (select 1 from public.profiles p where p.handle = candidate) loop
    n := n + 1;
    candidate := left(base, 30 - char_length(n::text)) || n::text;
  end loop;
  insert into public.profiles (id, handle, display_name) values (new.id, candidate, name);
  insert into public.space_members (space_id, profile_id)
    select s.id, new.id from public.spaces s where s.kind = 'lounge';
  return new;
end $$;

create or replace function private.guard_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.id <> old.id or new.created_at <> old.created_at then raise exception 'That can''t be changed.'; end if;
  if new.platform_role <> old.platform_role or new.tier <> old.tier then
    if not private.is_super_admin() then raise exception 'Only the super-admin can change roles and tiers.'; end if;
    if 'super_admin' in (new.platform_role, old.platform_role) then raise exception 'The super-admin role can''t be given or taken here.'; end if;
  end if;
  if old.id <> auth.uid() and not private.is_super_admin() then
    if (to_jsonb(new) - 'avatar' - 'banner') <> (to_jsonb(old) - 'avatar' - 'banner') then
      raise exception 'Moderators can change a member''s pictures only.';
    end if;
  end if;
  if new.handle <> old.handle then
    if old.id = auth.uid() and not private.is_super_admin()
       and old.handle_changed_at is not null and old.handle_changed_at > now() - interval '30 days' then
      raise exception 'You can change your handle once every 30 days.';
    end if;
    new.handle_changed_at := now();
  end if;
  return new;
end $$;

drop function if exists private.refuse_deleted_account(), private.can_tag(uuid), private.touch_account_settings(),
  private.onboarding_json(public.profiles), private.onboarding_steps(), private.check_profile_role_order(),
  private.guard_profile_role(), private.replace_roles(uuid, jsonb), private.raise_problems(text[]),
  private.role_selection_problems(jsonb, text[]), private.picture_problem(jsonb), private.bio_problems(text),
  private.plain_length(text), private.basics_problems(jsonb), private.apply_handle_change(uuid, text, text),
  private.handle_change_problems(uuid, text), private.next_free_handle(text), private.handle_taken(text, uuid),
  private.handle_from_name(text, text), private.is_reserved_handle(text), private.reserved_handles();
drop table if exists private.handle_holds;

alter table public.profiles
  drop column if exists deleted_at,
  drop column if exists onboarding_finished_at,
  drop column if exists onboarding_skipped,
  drop column if exists onboarding_done;
