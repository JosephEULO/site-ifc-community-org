-- File 67: Onboarding sign-ups (Joey, Nov 17: "cards answered should be saved to the community database, to an
-- Onboarding Section in the admin's Member dashboard. With an Invite link and a INVITE button").
-- The public front site's sign-up card calls public.onboarding_signup with the anon key, or, while Turnstile (the "I'm
-- human" check) is on, the onboarding-signup server function, which checks the token first. Visitors can only add a
-- card that way: no table access, and the answer is the same whether or not the email is already there. The Super
-- Admin reads the cards in Admin, Members, Onboarding and invites each person; the invite email goes out through Brevo
-- from the onboarding-invite server function, with a join link that fills in the join form. Only someone who joins
-- through that link, with the card's email confirmed, has their card fill the empty parts of their profile; the card
-- then turns "joined".
-- A module ('onboarding'), off to start: while it's off the card is refused and nothing is stored.
-- Needs file 56 (newsletter sign-up for visitors). If file 56 is ever run again, run this file again after it: 56
-- redefines Brevo's daily room without the invite emails counted here.

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'newsletter_daily' and column_name = 'confirms') then
    raise exception 'Run file 56 (newsletter sign-up for visitors) first.';
  end if;
end $$;

insert into public.community_modules (id, enabled) values ('onboarding', false) on conflict (id) do nothing;

-- 1. The cards ----------------------------------------------------------------------------------------------------------
create table if not exists public.onboarding_signups (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) <= 254 and email = lower(email)
    and email ~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$'),
  first_name text not null check (char_length(btrim(first_name)) between 1 and 60),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 60),
  role text not null check (char_length(btrim(role)) between 1 and 60),
  role_other text check (role_other is null or char_length(btrim(role_other)) between 1 and 60),
  country text not null check (char_length(btrim(country)) between 1 and 80),
  state text check (state is null or char_length(btrim(state)) between 1 and 80),
  city text not null check (char_length(btrim(city)) between 1 and 80),
  work_link text check (work_link is null or (char_length(work_link) <= 300 and work_link ~* '^https?://[^\s]+$')),
  why_joining text[] not null default '{}' check (cardinality(why_joining) <= 6 and why_joining <@ array[
    'find_collaborators', 'cast_or_crew', 'learn_and_grow', 'get_work_seen', 'find_paid_work', 'come_to_events']::text[]),
  status text not null default 'new' check (status in ('new', 'invited', 'joined')),
  invite_token text unique check (invite_token is null or invite_token ~ '^[0-9a-f]{64}$'),
  invite_expires_at timestamptz,
  invited_at timestamptz,
  invited_by uuid references public.profiles (id) on delete set null,
  invite_count integer not null default 0 check (invite_count >= 0),
  joined_at timestamptz,
  profile_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint onboarding_signups_other_needs_words check (role <> 'other' or role_other is not null)
);
create unique index if not exists onboarding_signups_email on public.onboarding_signups (email);
create index if not exists onboarding_signups_newest on public.onboarding_signups (created_at desc);
-- An earlier draft kept the connection hash on the card; it lives only with the attempts now.
alter table public.onboarding_signups drop column if exists ip_hash;

-- Attempts, for the limits (kept a day; no email, only hashes).
create table if not exists public.onboarding_signup_attempts (
  id bigint generated always as identity primary key,
  ip_hash bytea,
  created_at timestamptz not null default now()
);
create index if not exists onboarding_signup_attempts_ip on public.onboarding_signup_attempts (ip_hash, created_at);
create index if not exists onboarding_signup_attempts_day on public.onboarding_signup_attempts (created_at);

alter table public.onboarding_signups enable row level security;
alter table public.onboarding_signup_attempts enable row level security;
revoke all on public.onboarding_signups, public.onboarding_signup_attempts from public, anon, authenticated;
grant select, update (status) on public.onboarding_signups to authenticated;
grant all on public.onboarding_signups, public.onboarding_signup_attempts to service_role;
drop policy if exists "onboarding cards: the Super Admin reads" on public.onboarding_signups;
create policy "onboarding cards: the Super Admin reads" on public.onboarding_signups for select to authenticated
  using (private.is_super_admin());
drop policy if exists "onboarding cards: the Super Admin updates" on public.onboarding_signups;
create policy "onboarding cards: the Super Admin updates" on public.onboarding_signups for update to authenticated
  using (private.is_super_admin()) with check (private.is_super_admin());

-- Invite emails share Brevo's free 300 a day with the newsletter.
alter table public.newsletter_daily add column if not exists invites integer not null default 0;
create or replace function private.newsletter_brevo_room() returns integer
language sql stable security definer set search_path = '' as $$
  select 300 - coalesce((select d.sent + d.confirms + d.invites from public.newsletter_daily d where d.day = private.newsletter_today()), 0)
$$;

-- 2. The card (anyone, with the anon key) ------------------------------------------------------------------------------
-- The connection the request came from, hashed. Only Cloudflare's own header is used: a sender can write any
-- x-forwarded-for they like. Null when there's none (those share one limited bucket).
create or replace function private.onboarding_ip_hash() returns bytea
language plpgsql stable set search_path = '' as $$
declare h json; ip text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    return null;
  end;
  ip := btrim(coalesce(h ->> 'cf-connecting-ip', ''));
  if ip = '' then return null; end if;
  return sha256(convert_to('ifc-onboarding-ip:' || ip, 'UTF8'));
end $$;

-- Empty or spaces-only text counts as missing.
create or replace function private.onboarding_text(v text) returns text
language sql immutable set search_path = '' as $$ select nullif(btrim(coalesce(v, '')), '') $$;

create or replace function private.onboarding_take_card(
  email text, first_name text, last_name text, role text, role_other text,
  country text, state text, city text, work_link text, why_joining text[], conn bytea
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e text := lower(btrim(coalesce(onboarding_take_card.email, '')));
  fn text := private.onboarding_text(onboarding_take_card.first_name);
  ln text := private.onboarding_text(onboarding_take_card.last_name);
  r text := private.onboarding_text(onboarding_take_card.role);
  ro text := private.onboarding_text(onboarding_take_card.role_other);
  co text := private.onboarding_text(onboarding_take_card.country);
  st text := private.onboarding_text(onboarding_take_card.state);
  ci text := private.onboarding_text(onboarding_take_card.city);
  wl text := private.onboarding_text(onboarding_take_card.work_link);
  why text[];
  ih bytea := onboarding_take_card.conn;
  existing public.onboarding_signups;
begin
  if not private.module_on('onboarding') then return jsonb_build_object('result', 'off'); end if;

  if char_length(e) > 254 or e !~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$' then
    return jsonb_build_object('result', 'invalid', 'field', 'email'); end if;
  if fn is null or char_length(fn) > 60 then return jsonb_build_object('result', 'invalid', 'field', 'first_name'); end if;
  if ln is null or char_length(ln) > 60 then return jsonb_build_object('result', 'invalid', 'field', 'last_name'); end if;
  if r is null or char_length(r) > 60 then return jsonb_build_object('result', 'invalid', 'field', 'role'); end if;
  if lower(r) = 'other' then
    r := 'other';
    if ro is null or char_length(ro) > 60 then return jsonb_build_object('result', 'invalid', 'field', 'role_other'); end if;
  else
    ro := null;
  end if;
  if co is null or char_length(co) > 80 then return jsonb_build_object('result', 'invalid', 'field', 'country'); end if;
  if st is not null and char_length(st) > 80 then return jsonb_build_object('result', 'invalid', 'field', 'state'); end if;
  if ci is null or char_length(ci) > 80 then return jsonb_build_object('result', 'invalid', 'field', 'city'); end if;
  if wl is not null and (char_length(wl) > 300 or wl !~* '^https?://[^\s]+$') then
    return jsonb_build_object('result', 'invalid', 'field', 'work_link'); end if;
  select coalesce(array_agg(distinct w order by w), '{}') into why from unnest(coalesce(onboarding_take_card.why_joining, '{}')) w;
  if cardinality(why) > 6 or not why <@ array['find_collaborators', 'cast_or_crew', 'learn_and_grow', 'get_work_seen',
       'find_paid_work', 'come_to_events']::text[] then
    return jsonb_build_object('result', 'invalid', 'field', 'why_joining'); end if;

  -- Limits: 5 an hour from one connection; requests with no connection address share one bucket of 30 an hour;
  -- 300 a day in all. Old attempts go.
  delete from public.onboarding_signup_attempts a where a.created_at < now() - interval '1 day';
  if (select count(*) from public.onboarding_signup_attempts a
      where a.ip_hash = coalesce(ih, sha256(convert_to('ifc-onboarding-ip:none', 'UTF8'))) and a.created_at > now() - interval '1 hour')
     >= (case when ih is null then 30 else 5 end) then
    return jsonb_build_object('result', 'slow_down');
  end if;
  if (select count(*) from public.onboarding_signup_attempts) >= 300 then return jsonb_build_object('result', 'busy'); end if;
  insert into public.onboarding_signup_attempts (ip_hash) values (coalesce(ih, sha256(convert_to('ifc-onboarding-ip:none', 'UTF8'))));

  -- One card per email: a card not yet invited takes the newer answers; otherwise it stays as it is.
  select * into existing from public.onboarding_signups s where s.email = e for update;
  if found then
    if existing.status = 'new' then
      update public.onboarding_signups s set first_name = fn, last_name = ln, role = r, role_other = ro, country = co,
        state = st, city = ci, work_link = wl, why_joining = why, updated_at = now()
      where s.id = existing.id;
    end if;
    return jsonb_build_object('result', 'ok');
  end if;
  insert into public.onboarding_signups (email, first_name, last_name, role, role_other, country, state, city, work_link, why_joining)
  values (e, fn, ln, r, ro, co, st, ci, wl, why);
  return jsonb_build_object('result', 'ok');
end $$;
revoke execute on function private.onboarding_take_card(text, text, text, text, text, text, text, text, text, text[], bytea) from public, anon, authenticated;

-- The front site's card, called with the anon key. While Turnstile (the "I'm human" check) is on, this way in is closed
-- and the card goes through the onboarding-signup server function instead, which checks the token first (Governor M2).
create or replace function public.onboarding_signup(
  email text, first_name text, last_name text, role text, role_other text default null,
  country text default null, state text default null, city text default null, work_link text default null,
  why_joining text[] default '{}'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.module_on('onboarding') then return jsonb_build_object('result', 'off'); end if;
  if private.service_module_on('turnstile') then return jsonb_build_object('result', 'human_check'); end if;
  return private.onboarding_take_card(email, first_name, last_name, role, role_other, country, state, city, work_link,
    why_joining, private.onboarding_ip_hash());
end $$;
revoke execute on function public.onboarding_signup(text, text, text, text, text, text, text, text, text, text[]) from public;
grant execute on function public.onboarding_signup(text, text, text, text, text, text, text, text, text, text[]) to anon, authenticated;

-- The onboarding-signup server function's way in (service role only), after its Turnstile check. ip is the
-- CF-Connecting-IP the function saw (Cloudflare sets it; a visitor can't).
create or replace function public.onboarding_signup_checked(
  email text, first_name text, last_name text, role text, role_other text,
  country text, state text, city text, work_link text, why_joining text[], ip text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return private.onboarding_take_card(email, first_name, last_name, role, role_other, country, state, city, work_link,
    why_joining, case when nullif(btrim(coalesce(ip, '')), '') is null then null else sha256(convert_to('ifc-onboarding-ip:' || btrim(ip), 'UTF8')) end);
end $$;
revoke execute on function public.onboarding_signup_checked(text, text, text, text, text, text, text, text, text, text[], text) from public, anon, authenticated;
grant execute on function public.onboarding_signup_checked(text, text, text, text, text, text, text, text, text, text[], text) to service_role;

-- What the front site needs to know before showing the card (anyone may ask): whether it's open, and whether to show
-- the "I'm human" check and send the card to the onboarding-signup server function.
create or replace function public.onboarding_signup_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('available', private.module_on('onboarding'), 'humanCheck', private.service_module_on('turnstile'))
$$;
revoke execute on function public.onboarding_signup_config() from public;
grant execute on function public.onboarding_signup_config() to anon, authenticated, service_role;

-- 3. Invites (the Super Admin) -------------------------------------------------------------------------------------------
-- The join link's token for a card: a new one when asked, when there's none, or when it has run out (30 days).
create or replace function public.onboarding_invite_link(signup uuid, fresh boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_signups;
begin
  if not private.is_super_admin() then raise exception 'permission denied for function onboarding_invite_link'; end if;
  select * into c from public.onboarding_signups s where s.id = signup for update;
  if not found then raise exception 'That sign-up isn''t there any more.'; end if;
  if c.status = 'joined' then raise exception 'They have already joined.'; end if;
  if fresh or c.invite_token is null or c.invite_expires_at is null or c.invite_expires_at < now() + interval '1 day' then
    update public.onboarding_signups s
      set invite_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), invite_expires_at = now() + interval '30 days', updated_at = now()
      where s.id = c.id returning * into c;
  end if;
  return jsonb_build_object('token', c.invite_token, 'expiresAt', c.invite_expires_at, 'email', c.email,
    'firstName', c.first_name, 'lastName', c.last_name);
end $$;
revoke execute on function public.onboarding_invite_link(uuid, boolean) from public, anon;
grant execute on function public.onboarding_invite_link(uuid, boolean) to authenticated;

-- After the invite email went out: the card turns "invited", and the email counts toward Brevo's day.
create or replace function public.mark_onboarding_invited(signup uuid) returns public.onboarding_signups
language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_signups;
begin
  if not private.is_super_admin() then raise exception 'permission denied for function mark_onboarding_invited'; end if;
  update public.onboarding_signups s
    set status = case when s.status = 'joined' then s.status else 'invited' end,
        invited_at = now(), invited_by = auth.uid(), invite_count = s.invite_count + 1, updated_at = now()
    where s.id = signup returning * into c;
  if not found then raise exception 'That sign-up isn''t there any more.'; end if;
  insert into public.newsletter_daily (day, invites) values (private.newsletter_today(), 1)
    on conflict (day) do update set invites = public.newsletter_daily.invites + 1;
  return c;
end $$;
revoke execute on function public.mark_onboarding_invited(uuid) from public, anon;
grant execute on function public.mark_onboarding_invited(uuid) to authenticated;

-- Whether Brevo has room today for one more invite email (the server function asks before sending).
create or replace function public.onboarding_invite_room() returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'permission denied for function onboarding_invite_room'; end if;
  return private.newsletter_brevo_room();
end $$;
revoke execute on function public.onboarding_invite_room() from public, anon;
grant execute on function public.onboarding_invite_room() to authenticated;

-- 4. Joining --------------------------------------------------------------------------------------------------------------
-- The join page, opened from an invite link: what to fill in. Nothing when the link is wrong, ran out or was used.
create or replace function public.onboarding_invite_preview(token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('email', s.email, 'firstName', s.first_name, 'lastName', s.last_name)
  from public.onboarding_signups s
  where private.module_on('onboarding') and token ~ '^[0-9a-f]{64}$' and s.invite_token = token
    and s.status <> 'joined' and s.invite_expires_at > now()
$$;
revoke execute on function public.onboarding_invite_preview(text) from public;
grant execute on function public.onboarding_invite_preview(text) to anon, authenticated;

-- The ISO code for a country the card gave by code or by name (the city list's names), or null.
create or replace function private.onboarding_country_code(country text) returns text
language sql stable set search_path = '' as $$
  select case
    when btrim(country) ~* '^[a-z]{2}$' and private.country_name(upper(btrim(country))) is not null then upper(btrim(country))
    else (select a || b from unnest(regexp_split_to_array('ABCDEFGHIJKLMNOPQRSTUVWXYZ', '')) a
            cross join unnest(regexp_split_to_array('ABCDEFGHIJKLMNOPQRSTUVWXYZ', '')) b
          where lower(private.country_name(a || b)) = lower(btrim(country)) limit 1)
  end
$$;

-- A member signed in with the email of a card: the card fills what their profile doesn't have yet (place, first role)
-- and turns "joined". Signing in proves the email, so no link is needed for this. Returns whether a card was used.
-- Only a card the Super Admin invited (an invite link exists only once they've sent it or copied it), only through
-- that invite's link (its token, still live), and only for the account with that confirmed email; nothing while the
-- switch is off (Governor M1).
drop function if exists public.claim_my_onboarding_signup();
create or replace function public.claim_my_onboarding_signup(invite text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mail text;
  c public.onboarding_signups;
  code text;
  rid text;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.module_on('onboarding') then return false; end if;
  if coalesce(invite, '') !~ '^[0-9a-f]{64}$' then return false; end if;
  select lower(u.email) into mail from auth.users u where u.id = me and u.email_confirmed_at is not null;
  if mail is null then return false; end if;
  select * into c from public.onboarding_signups s
    where s.invite_token = claim_my_onboarding_signup.invite and s.status <> 'joined' and s.invite_expires_at > now()
      and s.email = mail
    for update;
  if not found then return false; end if;
  if not exists (select 1 from public.profiles p where p.id = me and p.deleted_at is null) then return false; end if;

  -- Place: only when they have none yet, and only a country the city list knows.
  code := private.onboarding_country_code(c.country);
  if code is not null and not exists (select 1 from public.member_places m where m.profile_id = me) then
    insert into public.member_places (profile_id, country_code, region, city, from_list, updated_by)
    values (me, code, coalesce(c.state, ''), c.city, false, me);
    update public.profiles p set location = left(c.city || ', ' || coalesce(nullif(c.state, ''), private.country_name(code)), 80)
      where p.id = me and p.location = '';
  end if;
  -- First role: only when they have none, and the card's role is one on offer (by its name or another name for it).
  if c.role <> 'other' and not exists (select 1 from public.profile_roles r where r.profile_id = me) then
    select ro.id into rid from public.roles ro
      where ro.active and not ro.custom and (lower(ro.label) = lower(c.role) or lower(c.role) = any (select lower(x) from unnest(ro.aliases) x))
      order by ro.label limit 1;
    if rid is not null then insert into public.profile_roles (profile_id, role_id, rank) values (me, rid, 1); end if;
  end if;

  update public.onboarding_signups s set status = 'joined', joined_at = now(), profile_id = me, invite_token = null,
    invite_expires_at = null, updated_at = now() where s.id = c.id;
  return true;
end $$;
revoke execute on function public.claim_my_onboarding_signup(text) from public, anon;
grant execute on function public.claim_my_onboarding_signup(text) to authenticated;

-- 5. Removing --------------------------------------------------------------------------------------------------------------
-- The Super Admin removes a card (spam, a mistake, a request to forget them).
create or replace function public.remove_onboarding_signup(signup uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'permission denied for function remove_onboarding_signup'; end if;
  delete from public.onboarding_signups s where s.id = signup;
  return found;
end $$;
revoke execute on function public.remove_onboarding_signup(uuid) from public, anon;
grant execute on function public.remove_onboarding_signup(uuid) to authenticated;

-- A member's account deleted (or removed outright): the card they joined from goes too.
create or replace function private.forget_onboarding_card() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    delete from public.onboarding_signups s where s.profile_id = old.id;
    return old;
  end if;
  if new.deleted_at is not null and old.deleted_at is null then
    delete from public.onboarding_signups s where s.profile_id = new.id;
  end if;
  return new;
end $$;
revoke execute on function private.forget_onboarding_card() from public, anon, authenticated;
drop trigger if exists forget_onboarding_card on public.profiles;
create trigger forget_onboarding_card after update of deleted_at on public.profiles
  for each row execute function private.forget_onboarding_card();
drop trigger if exists forget_onboarding_card_on_delete on public.profiles;
create trigger forget_onboarding_card_on_delete before delete on public.profiles
  for each row execute function private.forget_onboarding_card();

revoke execute on function private.onboarding_ip_hash(), private.onboarding_text(text), private.onboarding_country_code(text) from public, anon, authenticated;
