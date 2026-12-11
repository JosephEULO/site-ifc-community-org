-- Phase 2, milestone 3: Space invite links (Joey, 2026-11-11, plan section 2b).
--   * Made by Super Admins, and by a Space's moderators for their own Spaces. Never for Indie Film Lab
--     (people apply, and only Joseph approves) and never for the Lounge (everyone is in it already).
--   * Each link has a long random code. Only its SHA-256 is stored, so the full link is shown once, when
--     it's made; afterwards the list shows its last four characters.
--   * Limits: an expiry (14 days by default, at most 90), a number of uses (25 by default, at most 1000) and
--     a Revoke that stops it at once. The creator sees how many people joined through it.
--   * Accepting adds the signed-in member to that one Space, and nothing else: no tier, no role, never the
--     Lab. Someone new signs up first (and joins the Lounge like everyone), then accepts. An existing member
--     of the Space uses no place on the link.
--   * Every link made, used and revoked is in the audit log, with who joined through which link, and the
--     creator gets a notification when someone joins.
-- Undo: supabase/rollbacks/20261112101400_space_invites.down.sql

alter type public.audit_area add value if not exists 'invite';

create table public.space_invites (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  -- The code's last four characters, to tell links apart in the list.
  token_hint text not null check (token_hint ~ '^[A-Za-z0-9_-]{4}$'),
  expires_at timestamptz not null,
  max_uses int not null check (max_uses between 1 and 1000),
  use_count int not null default 0 check (use_count >= 0 and use_count <= max_uses),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint expires_within_90_days check (expires_at <= created_at + interval '90 days 1 minute')
);
create index space_invites_by_space on public.space_invites (space_id, created_at desc);

-- Who joined through which link.
create table public.space_invite_uses (
  invite_id uuid not null references public.space_invites (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (invite_id, profile_id)
);

create function private.can_manage_invites(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.space_kind_of(space) = 'group' and (private.is_super_admin() or private.is_space_moderator(space))
$$;

create function private.invite_hash(token text) returns bytea
language sql immutable set search_path = '' as $$
  select sha256(convert_to(coalesce(token, ''), 'UTF8'))
$$;

-- Where a link stands, in one word the app turns into a message.
create function private.invite_status(i public.space_invites) returns text
language sql stable set search_path = '' as $$
  select case
    when i.id is null then 'invalid'
    when i.revoked_at is not null then 'revoked'
    when i.expires_at <= now() then 'expired'
    when i.use_count >= i.max_uses then 'used_up'
    else 'active' end
$$;

-- Make a link. The full code comes back only here.
create function public.create_space_invite(space uuid, days int default 14, max_uses int default 25) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.spaces;
  token text;
  result public.space_invites;
begin
  if auth.uid() is null then raise exception 'Sign in to make an invite link.'; end if;
  select * into s from public.spaces x where x.id = create_space_invite.space;
  if s.id is null or not (private.can_see_space(s.id) or private.is_space_moderator(s.id)) then raise exception 'Space not found.'; end if;
  if s.kind = 'lab' then raise exception 'Indie Film Lab has no invite links: people apply, and every application is reviewed by hand.'; end if;
  if s.kind = 'lounge' then raise exception 'Everyone joins the Lounge automatically, so it needs no invite link.'; end if;
  if not private.can_manage_invites(s.id) then raise exception 'Only this Space''s moderators and Super Admins can make invite links.'; end if;
  if days is null or days not between 1 and 90 then raise exception 'Links can last from 1 to 90 days.'; end if;
  if max_uses is null or max_uses not between 1 and 1000 then raise exception 'Links can be used from 1 to 1000 times.'; end if;
  -- 256 random bits from two version-4 UUIDs (244 of them random), written URL-safe.
  token := translate(rtrim(encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '='), '+/', '-_');
  insert into public.space_invites (space_id, created_by, token_hash, token_hint, expires_at, max_uses)
    values (s.id, auth.uid(), private.invite_hash(token), right(token, 4), now() + make_interval(days => days), max_uses)
    returning * into result;
  perform private.write_audit('invite', 'Made an invite link for ' || s.name,
    'Ends in …' || result.token_hint || '. Lasts ' || days || ' day' || case when days = 1 then '' else 's' end || ', up to ' || max_uses || ' use' || case when max_uses = 1 then '' else 's' end || '.');
  return jsonb_build_object('id', result.id, 'token', token, 'tokenHint', result.token_hint, 'spaceId', s.id,
    'expiresAt', result.expires_at, 'maxUses', result.max_uses, 'useCount', 0, 'createdAt', result.created_at, 'createdBy', result.created_by);
end $$;

create function public.revoke_space_invite(invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.space_invites;
begin
  select * into i from public.space_invites x where x.id = revoke_space_invite.invite for update;
  if i.id is null or not private.can_manage_invites(i.space_id) then raise exception 'Invite link not found.'; end if;
  if i.revoked_at is not null then raise exception 'This link is already turned off.'; end if;
  update public.space_invites set revoked_at = now(), revoked_by = auth.uid() where id = i.id;
  perform private.write_audit('invite', 'Turned off an invite link for ' || (select s.name from public.spaces s where s.id = i.space_id),
    'Ends in …' || i.token_hint || '. ' || i.use_count || ' joined through it.');
end $$;

-- What an invite link leads to, before signing in. The Space is named only while the link works.
create function public.space_invite_preview(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  i public.space_invites;
  s public.spaces;
  status text;
begin
  select * into i from public.space_invites x where x.token_hash = private.invite_hash(token);
  status := private.invite_status(i);
  if status <> 'active' then return jsonb_build_object('status', status); end if;
  select * into s from public.spaces x where x.id = i.space_id;
  return jsonb_build_object('status', status, 'spaceId', s.id, 'slug', s.slug, 'name', s.name, 'tagline', s.tagline,
    'visibility', s.visibility, 'alreadyMember', private.is_space_member(s.id));
end $$;

-- Join a Space through its invite link. Adds the caller to that Space, and nothing else.
create function public.accept_space_invite(token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  i public.space_invites;
  s public.spaces;
begin
  if me is null then raise exception 'Join the Collective or sign in first, then open the link again.'; end if;
  if exists (select 1 from public.profiles x where x.id = me and x.deleted_at is not null) then raise exception 'This account was deleted.'; end if;
  select * into i from public.space_invites x where x.token_hash = private.invite_hash(token) for update;
  case private.invite_status(i)
    when 'invalid' then raise exception 'This invite link isn''t valid. Check that you copied all of it.';
    when 'revoked' then raise exception 'This invite link was turned off. Ask whoever sent it for a new one.';
    when 'expired' then raise exception 'This invite link has expired. Ask whoever sent it for a new one.';
    when 'used_up' then raise exception 'This invite link has been used as many times as it allows. Ask whoever sent it for a new one.';
    else null;
  end case;
  select * into s from public.spaces x where x.id = i.space_id;
  -- Belt and braces: links are never made for these, but an invite can't open them in any case.
  if s.kind <> 'group' then raise exception 'This invite link can''t be used.'; end if;
  if private.is_space_member(s.id) then
    return jsonb_build_object('spaceId', s.id, 'slug', s.slug, 'name', s.name, 'alreadyMember', true);
  end if;
  insert into public.space_members (space_id, profile_id) values (s.id, me);
  update public.space_invites set use_count = use_count + 1 where id = i.id;
  insert into public.space_invite_uses (invite_id, profile_id) values (i.id, me) on conflict do nothing;
  perform private.write_audit('invite', private.display_name_of(me) || ' joined ' || s.name || ' through an invite link',
    'Link ending in …' || i.token_hint || ', made by ' || private.display_name_of(i.created_by) || '.');
  perform private.notify(i.created_by, 'invite_accepted', me, null, null, s.id);
  return jsonb_build_object('spaceId', s.id, 'slug', s.slug, 'name', s.name, 'alreadyMember', false);
end $$;

-- A deleted account's links stop working (the earlier version, 20261112101200, plus this).
create or replace function private.forget_deleted_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mentions where profile_id = new.id;
  delete from public.notifications where profile_id = new.id;
  update public.space_invites set revoked_at = now() where created_by = new.id and revoked_at is null;
  return null;
end $$;

alter table public.space_invites enable row level security;
alter table public.space_invite_uses enable row level security;
create policy "Space moderators and Super Admins see a Space's links" on public.space_invites for select
  using (private.can_manage_invites(space_id));
create policy "Space moderators and Super Admins see who joined through a link" on public.space_invite_uses for select
  using (exists (select 1 from public.space_invites i where i.id = invite_id and private.can_manage_invites(i.space_id)));

-- Nobody reads a link's hash, and links are made, used and revoked only through the functions above.
revoke all on public.space_invites, public.space_invite_uses from anon, authenticated;
grant select (id, space_id, created_by, token_hint, expires_at, max_uses, use_count, revoked_at, revoked_by, created_at)
  on public.space_invites to authenticated;
grant select on public.space_invite_uses to authenticated;
grant all on public.space_invites, public.space_invite_uses to service_role;

revoke execute on function public.create_space_invite(uuid, int, int), public.revoke_space_invite(uuid),
  public.accept_space_invite(text), public.space_invite_preview(text) from public, anon;
grant execute on function public.create_space_invite(uuid, int, int), public.revoke_space_invite(uuid),
  public.accept_space_invite(text) to authenticated;
grant execute on function public.space_invite_preview(text) to anon, authenticated;
