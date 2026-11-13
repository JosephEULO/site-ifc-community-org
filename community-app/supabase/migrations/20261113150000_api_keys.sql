-- Phase 2, milestone 9b follow-up: API keys in the Super Admin dashboard (Joey, 2026-11-13: "a place in the super admin
-- dashboard where I can enter api keys for any tools").
--
-- Same pattern as Stripe's keys (milestone 6, save_stripe_keys / stripe_server_config):
--   * each value is stored in Supabase Vault (encrypted); the browser only ever gets its last 4 characters;
--   * only the Super Admin saves, replaces or removes a key, through functions that check the role inside; each change
--     writes an audit line naming the key and its last 4 characters, never the value;
--   * only the server role (Edge Functions) reads values, through api_key_values(); the functions fall back to their
--     Supabase secrets when a key isn't saved here.
-- Built-in keys: the Claude API, Cloudflare Stream (also camera Live), Agora and Resend; OpenAI and Google Gemini are kept
-- for future use (nothing uses them yet). Stripe stays in Admin, Billing.
-- Custom keys (UPPER_SNAKE_CASE names) are for future tools. Visitors, members, moderators and AI accounts get nothing.

-- 1. Which keys are built in, and what each looks like -------------------------------------------------------------------

-- The service a built-in key belongs to and the check its value must pass; no row for anything else.
create function private.api_key_rule(key_name text) returns table (service text, pattern text, problem text)
language sql immutable set search_path = '' as $$
  select r.service, r.pattern, r.problem from (values
    ('ANTHROPIC_API_KEY', 'anthropic', '^sk-ant-[A-Za-z0-9_-]{20,250}$', 'A Claude API key starts with sk-ant-.'),
    ('CLOUDFLARE_ACCOUNT_ID', 'cloudflare_stream', '^[a-f0-9]{32}$', 'The Cloudflare account ID is 32 letters and digits (a to f, 0 to 9).'),
    ('CLOUDFLARE_STREAM_API_TOKEN', 'cloudflare_stream', '^[A-Za-z0-9_-]{30,200}$', 'Paste the Stream API token as Cloudflare shows it.'),
    ('CLOUDFLARE_STREAM_KEY_ID', 'cloudflare_stream', '^[a-f0-9]{32}$', 'The signing key ID is 32 letters and digits (a to f, 0 to 9).'),
    ('CLOUDFLARE_STREAM_KEY_JWK', 'cloudflare_stream', '^[A-Za-z0-9+/=]{100,}$', 'Paste the signing key''s "jwk" value (a long base64 text).'),
    ('CLOUDFLARE_STREAM_CUSTOMER_CODE', 'cloudflare_stream', '^[a-z0-9]{6,64}$', 'The customer code is the part after customer- in Stream''s playback addresses.'),
    ('AGORA_APP_ID', 'agora', '^[0-9a-fA-F]{32}$', 'The Agora App ID is 32 letters and digits.'),
    ('AGORA_APP_CERTIFICATE', 'agora', '^[0-9a-fA-F]{32}$', 'The Agora App Certificate is 32 letters and digits.'),
    ('OPENAI_API_KEY', 'openai', '^sk-[A-Za-z0-9_-]{20,250}$', 'An OpenAI API key starts with sk-.'),
    ('GEMINI_API_KEY', 'gemini', '^AIza[0-9A-Za-z_-]{35}$', 'A Gemini API key starts with AIza and is 39 characters long.'),
    ('RESEND_API_KEY', 'resend', '^re_[A-Za-z0-9_]{10,200}$', 'A Resend API key starts with re_.'),
    ('EMAIL_FROM', 'resend', '^([^<>@]{1,80} <)?[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}>?$', 'Write the sender like Indie Film Lab <lab@theindiefilmcollective.org>.'),
    ('EMAIL_REPLY_TO', 'resend', '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$', 'The reply-to is one email address.')
  ) as r (name, service, pattern, problem)
  where r.name = key_name
$$;

-- Names a custom key may not take: the built-in ones, Supabase's own, the app's address, and Stripe (Admin, Billing).
create function private.api_key_name_reserved(key_name text) returns boolean
language sql immutable set search_path = '' as $$
  select exists (select 1 from private.api_key_rule(key_name))
    or key_name ~ '^(SUPABASE_|SB_|STRIPE_)' or key_name in ('APP_ORIGIN', 'DENO_DEPLOYMENT_ID')
$$;

-- 2. Tables ----------------------------------------------------------------------------------------------------------------

create table public.api_keys (
  name text primary key check (name ~ '^[A-Z][A-Z0-9_]{1,63}$'),
  service text not null check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'resend', 'custom')),
  vault_id uuid not null,
  -- The last 4 characters, or null for a value too short to show any of it.
  hint text check (hint is null or char_length(hint) = 4),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

-- The last "Check connection" per service (the check-integration function writes it).
create table public.integration_checks (
  service text primary key check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'resend')),
  checked_at timestamptz not null default now(),
  ok boolean not null,
  message text not null default '' check (char_length(message) <= 300)
);

alter table public.api_keys enable row level security;
alter table public.integration_checks enable row level security;
-- No reading rules: members never read these tables. The Super Admin sees them through api_keys_status().

-- 3. The Super Admin's side ------------------------------------------------------------------------------------------------

create function private.api_keys_status_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'keys', coalesce((select jsonb_agg(jsonb_build_object('name', k.name, 'service', k.service, 'hint', k.hint, 'updatedAt', k.updated_at) order by k.name)
      from public.api_keys k), '[]'::jsonb),
    'checks', coalesce((select jsonb_object_agg(c.service, jsonb_build_object('checkedAt', c.checked_at, 'ok', c.ok, 'message', c.message))
      from public.integration_checks c), '{}'::jsonb))
$$;

-- Saved keys by name and last 4 characters, and the last check per service. Super Admin only.
create function public.api_keys_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin can see API keys.'; end if;
  return private.api_keys_status_json();
end $$;

-- Save or replace one key. A built-in name checks its value's shape; custom = true adds a key for another tool.
create function public.save_api_key(key_name text, key_value text, custom boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n text := upper(btrim(coalesce(key_name, '')));
  v text := btrim(coalesce(key_value, ''));
  r record;
  svc text;
  existing public.api_keys;
  vid uuid;
  h text;
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin saves API keys.'; end if;
  if n !~ '^[A-Z][A-Z0-9_]{1,63}$' then raise exception 'Name the key in capitals, digits and underscores, like MY_TOOL_API_KEY.'; end if;
  if v = '' then raise exception 'Paste the key.'; end if;
  if char_length(v) > 10000 or v ~ '[[:cntrl:]]' then raise exception 'That key can''t be saved: it''s too long or has line breaks in it.'; end if;
  select * into r from private.api_key_rule(n);
  if custom then
    if private.api_key_name_reserved(n) then raise exception 'That name is taken: choose another name for a custom key.'; end if;
    svc := 'custom';
  else
    if r.service is null then raise exception 'That key isn''t one of the built-in ones. Add it as a custom key.'; end if;
    if v !~ r.pattern then raise exception '%', r.problem; end if;
    svc := r.service;
  end if;
  select * into existing from public.api_keys k where k.name = n for update;
  if existing.name is not null and existing.service <> svc then raise exception 'That name is taken: choose another name for a custom key.'; end if;
  vid := existing.vault_id;
  if vid is not null and exists (select 1 from vault.secrets s where s.id = vid) then
    perform vault.update_secret(vid, v);
  else
    select s.id into vid from vault.secrets s where s.name = 'ifc_key_' || lower(n);
    if vid is not null then perform vault.update_secret(vid, v);
    else vid := vault.create_secret(v, 'ifc_key_' || lower(n), 'Indie Film Collective: ' || n || ' (saved from the Super Admin dashboard)');
    end if;
  end if;
  h := case when char_length(v) >= 12 then right(v, 4) end;
  insert into public.api_keys (name, service, vault_id, hint, updated_at, updated_by) values (n, svc, vid, h, now(), auth.uid())
    on conflict (name) do update set vault_id = excluded.vault_id, hint = excluded.hint, updated_at = now(), updated_by = auth.uid();
  -- A new value needs a fresh check.
  delete from public.integration_checks c where c.service = svc;
  perform private.write_audit('operations', case when existing.name is null then 'Saved API key ' else 'Replaced API key ' end || n,
    coalesce('Ending …' || h || '.', 'Saved.') || ' The value is kept encrypted and isn''t shown.');
  return private.api_keys_status_json();
end $$;

-- Remove one key: its Vault value goes too, and the Edge Functions fall back to their Supabase secret (if any).
create function public.remove_api_key(key_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k public.api_keys;
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin removes API keys.'; end if;
  select * into k from public.api_keys x where x.name = upper(btrim(coalesce(key_name, ''))) for update;
  if k.name is null then raise exception 'That key isn''t saved.'; end if;
  begin
    delete from vault.secrets s where s.id = k.vault_id or s.name = 'ifc_key_' || lower(k.name);
  exception when insufficient_privilege then
    -- Where Vault doesn't allow deleting, blank the saved value instead.
    perform vault.update_secret(s.id, '') from vault.secrets s where s.id = k.vault_id or s.name = 'ifc_key_' || lower(k.name);
  end;
  delete from public.api_keys x where x.name = k.name;
  delete from public.integration_checks c where c.service = k.service;
  perform private.write_audit('operations', 'Removed API key ' || k.name, 'The functions use their server secret for it, if one is set.');
  return private.api_keys_status_json();
end $$;

-- 4. The server's side (service role only) ---------------------------------------------------------------------------------

-- The saved values for the names asked, from Vault. Names that aren't saved (or were blanked) are left out.
create function public.api_key_values(key_names text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(k.name, d.decrypted_secret), '{}'::jsonb)
  from public.api_keys k join vault.decrypted_secrets d on d.id = k.vault_id
  where k.name = any (key_names) and coalesce(d.decrypted_secret, '') <> ''
$$;

-- The check-integration function records whether the service accepted the key.
create function public.record_integration_check(service text, ok boolean, message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.integration_checks (service, checked_at, ok, message) values (service, now(), ok, left(coalesce(message, ''), 300))
    on conflict on constraint integration_checks_pkey do update set checked_at = now(), ok = excluded.ok, message = excluded.message;
  return private.api_keys_status_json();
end $$;

-- 5. Grants: nothing for visitors or members; the Super Admin goes through the functions -----------------------------------

revoke all on public.api_keys, public.integration_checks from anon, authenticated, service_role;
grant all on public.api_keys, public.integration_checks to service_role;

revoke execute on function private.api_key_rule(text), private.api_key_name_reserved(text), private.api_keys_status_json()
  from public, anon, authenticated;
revoke execute on function public.api_keys_status(), public.save_api_key(text, text, boolean), public.remove_api_key(text),
  public.api_key_values(text[]), public.record_integration_check(text, boolean, text)
  from public, anon, authenticated;
grant execute on function public.api_keys_status(), public.save_api_key(text, text, boolean), public.remove_api_key(text) to authenticated;
grant execute on function public.api_keys_status(), public.api_key_values(text[]), public.record_integration_check(text, boolean, text) to service_role;
