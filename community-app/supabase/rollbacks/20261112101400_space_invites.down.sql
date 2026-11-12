-- Undo 20261112101400_space_invites.sql. Invite links and their history are removed; people who joined
-- through one stay in the Space, and the audit log keeps its rows. The 'invite' audit area stays
-- (PostgreSQL can't drop an enum value), which is harmless.
drop function if exists public.accept_space_invite(text);
drop function if exists public.space_invite_preview(text);
drop function if exists public.revoke_space_invite(uuid);
drop function if exists public.create_space_invite(uuid, int, int);
drop function if exists private.invite_status(public.space_invites);
drop table if exists public.space_invite_uses;
drop table if exists public.space_invites;
drop function if exists private.invite_hash(text);
drop function if exists private.can_manage_invites(uuid);

create or replace function private.forget_deleted_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mentions where profile_id = new.id;
  delete from public.notifications where profile_id = new.id;
  return null;
end $$;
