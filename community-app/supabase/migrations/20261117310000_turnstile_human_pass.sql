-- Cloudflare Turnstile on new posts and comments (Joey, 2026-11-16). Needs 20261117300000_service_modules.sql.
--
-- Sign-up, sign-in and password reset go straight to Supabase Auth, so Supabase checks the Turnstile token there once the
-- Super Admin turns on its captcha setting (Authentication, Attack Protection). Posts and comments are checked here:
--   1. The browser shows the Turnstile check in the post and comment boxes and sends its token to the verify-human
--      function, which runs on the Cloudflare functions Worker. The Worker asks Cloudflare (siteverify) with the secret
--      key, and only if Cloudflare says yes, gives the member a "human pass" for 30 minutes (public.grant_human_pass,
--      server only).
--   2. While the Turnstile module is on, a member's new post or comment needs a pass that hasn't run out. Moderators,
--      the Super Admin, AI accounts and the server itself (no signed-in member) don't need one.
-- With the module off, or its keys removed, nothing changes for anyone.
-- Rollback: supabase/rollbacks/20261117310000_turnstile_human_pass.down.sql

create table private.human_passes (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  expires_at timestamptz not null,
  granted_at timestamptz not null default now()
);
revoke all on private.human_passes from public, anon, authenticated;

-- Does this member need a pass to post right now?
create function private.human_check_required(who uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select who is not null and private.service_module_on('turnstile') and not private.is_ai_account(who) and not private.can_moderate()
$$;

create function private.has_human_pass(who uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.human_passes h where h.profile_id = who and h.expires_at > now())
$$;

-- Only for a member posting as themselves; the server and the SQL editor (no signed-in member) are never stopped.
create function private.require_human_pass() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.author_id = auth.uid() and private.human_check_required(auth.uid()) and not private.has_human_pass(auth.uid()) then
    raise exception 'human_check_needed: Finish the quick "I''m human" check, then try again.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger require_human_pass before insert on public.posts for each row execute function private.require_human_pass();
create trigger require_human_pass before insert on public.comments for each row execute function private.require_human_pass();

-- The verify-human function calls this with the service role, only after Cloudflare accepted the token.
create function public.grant_human_pass(who uuid, minutes int default 30) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare until timestamptz := now() + make_interval(mins => least(greatest(coalesce(minutes, 30), 1), 60));
begin
  if not exists (select 1 from public.profiles p where p.id = who and p.deleted_at is null) then raise exception 'That account isn''t here.'; end if;
  insert into private.human_passes (profile_id, expires_at, granted_at) values (who, until, now())
    on conflict (profile_id) do update set expires_at = excluded.expires_at, granted_at = now();
  return until;
end $$;

-- For the post and comment boxes: should they show the check, and until when the member's pass lasts.
create function public.human_check_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('required', private.human_check_required(auth.uid()),
    'validUntil', (select h.expires_at from private.human_passes h where h.profile_id = auth.uid() and h.expires_at > now()))
$$;

revoke execute on function private.human_check_required(uuid), private.has_human_pass(uuid), private.require_human_pass() from public, anon, authenticated;
revoke execute on function public.grant_human_pass(uuid, int), public.human_check_status() from public, anon;
grant execute on function public.grant_human_pass(uuid, int) to service_role;
revoke execute on function public.grant_human_pass(uuid, int) from authenticated;
grant execute on function public.human_check_status() to authenticated;
