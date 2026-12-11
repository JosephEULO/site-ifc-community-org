-- Phase 2, milestone 9b follow-up: API keys in the Super Admin dashboard (Joey, 2026-11-13: "a place in the super admin
-- dashboard where I can enter api keys for any tools").
--
-- Same pattern as Stripe's keys (milestone 6, save_stripe_keys / stripe_server_config):
--   * each value is stored in Supabase Vault (encrypted); the browser only ever gets its last 4 characters;
--   * only the Super Admin saves, replaces or removes a key, through functions that check the role inside; each change
--     writes an audit line naming the key and its last 4 characters, never the value;
--   * only the server role (Edge Functions) reads values, through api_key_values(); the functions fall back to their
--     Supabase secrets when a key isn't saved here.
-- Built-in keys: the Claude API, Cloudflare Stream (also camera Live), Agora and Resend; OpenAI and Google Gemini, used
-- when picked as the AI provider (section 6). Stripe stays in Admin, Billing.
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

-- 6. Which AI provider the guide and the support helper use (Joey, 2026-11-13: "Make them selectable") -------------------
--
-- One setting for both: Claude (the default, claude-haiku-5-5), Google Gemini or OpenAI, each with its own model and
-- its price per million tokens. The prices are estimates from each provider's price list on 2026-11-13, editable here;
-- they price every call against the one monthly spend limit (guide_settings.monthly_spend_limit_usd), which now stops
-- the support helper too. guide_settings.model and support_settings.model are no longer read.

create table public.ai_settings (
  id boolean primary key default true check (id),
  provider text not null default 'anthropic' check (provider in ('anthropic', 'openai', 'gemini')),
  anthropic_model text not null default 'claude-haiku-5-5' check (anthropic_model ~ '^claude-[a-z0-9.-]{3,60}$'),
  openai_model text not null default 'gpt-5.4-mini' check (openai_model ~ '^(gpt-|o[0-9])[a-z0-9.-]{1,60}$'),
  gemini_model text not null default 'gemini-3.1-flash-lite' check (gemini_model ~ '^gemini-[a-z0-9.-]{3,60}$'),
  -- US dollars per million tokens, input and output, for the model picked (estimates, 2026-11-13).
  anthropic_input_price numeric(10, 4) not null default 0.10 check (anthropic_input_price between 0 and 1000),
  anthropic_output_price numeric(10, 4) not null default 0.50 check (anthropic_output_price between 0 and 1000),
  openai_input_price numeric(10, 4) not null default 0.75 check (openai_input_price between 0 and 1000),
  openai_output_price numeric(10, 4) not null default 4.50 check (openai_output_price between 0 and 1000),
  gemini_input_price numeric(10, 4) not null default 0.25 check (gemini_input_price between 0 and 1000),
  gemini_output_price numeric(10, 4) not null default 1.50 check (gemini_output_price between 0 and 1000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.ai_settings default values;
alter table public.ai_settings enable row level security;
-- No reading rules: the Super Admin reads it through ai_settings_status(), the server through ai_provider_config().

-- The picked provider's model and prices.
create function private.ai_current() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('provider', a.provider,
    'model', case a.provider when 'openai' then a.openai_model when 'gemini' then a.gemini_model else a.anthropic_model end,
    'inputPrice', case a.provider when 'openai' then a.openai_input_price when 'gemini' then a.gemini_input_price else a.anthropic_input_price end,
    'outputPrice', case a.provider when 'openai' then a.openai_output_price when 'gemini' then a.gemini_output_price else a.anthropic_output_price end)
  from public.ai_settings a
$$;

create function private.ai_settings_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', to_jsonb(a) - 'id' - 'updated_by',
    'current', private.ai_current(),
    'spendThisMonth', round(private.ai_spend_this_month(), 2),
    'monthlySpendLimitUsd', (select g.monthly_spend_limit_usd from public.guide_settings g),
    'keysSaved', coalesce((select jsonb_agg(k.name) from public.api_keys k where k.name in ('ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY')), '[]'::jsonb))
  from public.ai_settings a
$$;

create function public.ai_settings_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin sees the AI provider.'; end if;
  return private.ai_settings_json();
end $$;

create function public.save_ai_settings(settings jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  before_row jsonb;
  p text := settings->>'provider';
  am text := nullif(btrim(settings->>'anthropicModel'), '');
  om text := nullif(btrim(settings->>'openaiModel'), '');
  gm text := nullif(btrim(settings->>'geminiModel'), '');
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin changes the AI provider.'; end if;
  if p is not null and p not in ('anthropic', 'openai', 'gemini') then raise exception 'Choose Claude, Google Gemini or OpenAI.'; end if;
  if am is not null and am !~ '^claude-[a-z0-9.-]{3,60}$' then raise exception 'A Claude model name starts with claude-, like claude-haiku-5-5.'; end if;
  if om is not null and om !~ '^(gpt-|o[0-9])[a-z0-9.-]{1,60}$' then raise exception 'An OpenAI model name starts with gpt- (or o and a digit), like gpt-5.4-mini.'; end if;
  if gm is not null and gm !~ '^gemini-[a-z0-9.-]{3,60}$' then raise exception 'A Gemini model name starts with gemini-, like gemini-3.1-flash-lite.'; end if;
  select to_jsonb(a) - 'updated_at' - 'updated_by' - 'id' into before_row from public.ai_settings a;
  update public.ai_settings set
    provider = coalesce(p, provider),
    anthropic_model = coalesce(am, anthropic_model), openai_model = coalesce(om, openai_model), gemini_model = coalesce(gm, gemini_model),
    anthropic_input_price = coalesce((settings->>'anthropicInputPrice')::numeric, anthropic_input_price),
    anthropic_output_price = coalesce((settings->>'anthropicOutputPrice')::numeric, anthropic_output_price),
    openai_input_price = coalesce((settings->>'openaiInputPrice')::numeric, openai_input_price),
    openai_output_price = coalesce((settings->>'openaiOutputPrice')::numeric, openai_output_price),
    gemini_input_price = coalesce((settings->>'geminiInputPrice')::numeric, gemini_input_price),
    gemini_output_price = coalesce((settings->>'geminiOutputPrice')::numeric, gemini_output_price),
    updated_at = now(), updated_by = auth.uid();
  perform private.write_audit_about('ai', 'Changed the AI provider settings', null, null, before_row,
    (select to_jsonb(a) - 'updated_at' - 'updated_by' - 'id' from public.ai_settings a));
  return private.ai_settings_json();
end $$;

-- For the Edge Functions (service role): the provider and model to use, and whether this month's limit is reached.
create function public.ai_provider_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.ai_current() || jsonb_build_object(
    'spendThisMonth', round(private.ai_spend_this_month(), 4),
    'monthlySpendLimitUsd', g.monthly_spend_limit_usd,
    'overLimit', private.ai_spend_this_month() >= g.monthly_spend_limit_usd)
  from public.guide_settings g
$$;

-- Tokens a call used when nothing was stored (a refusal, a hand-off), so the spend limit still counts them.
create function public.record_ai_usage(feature text, input_tokens int, output_tokens int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if record_ai_usage.feature not in ('support', 'guide') then raise exception 'Unknown feature.'; end if;
  insert into public.ai_usage (day, feature, calls, input_tokens, output_tokens)
    values (current_date, record_ai_usage.feature, 0, greatest(coalesce(record_ai_usage.input_tokens, 0), 0), greatest(coalesce(record_ai_usage.output_tokens, 0), 0))
    on conflict on constraint ai_usage_pkey do update set input_tokens = public.ai_usage.input_tokens + excluded.input_tokens,
      output_tokens = public.ai_usage.output_tokens + excluded.output_tokens;
end $$;

-- Every call is priced at the picked provider's prices (milestone 9b priced Claude models by name).
create or replace function private.price_ai_usage() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c jsonb := private.ai_current(); din bigint; dout bigint;
begin
  din := new.input_tokens - case when tg_op = 'UPDATE' then old.input_tokens else 0 end;
  dout := new.output_tokens - case when tg_op = 'UPDATE' then old.output_tokens else 0 end;
  new.cost_usd := case when tg_op = 'UPDATE' then old.cost_usd else 0 end
    + (greatest(din, 0) * (c->>'inputPrice')::numeric + greatest(dout, 0) * (c->>'outputPrice')::numeric) / 1000000.0;
  return new;
end $$;

-- The support helper now stops at the monthly spend limit too (reason 'spend_limit'); otherwise as in milestone 7.
create or replace function public.support_helper_context(conversation uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.support_conversations;
  s public.support_settings;
  reason text;
begin
  select * into c from public.support_conversations x where x.id = conversation;
  select * into s from public.support_settings;
  if c.id is null then return jsonb_build_object('allowed', false, 'reason', 'missing'); end if;
  reason := case
    when not s.helper_on then 'off'
    when c.helper_paused then 'paused'
    when c.status <> 'open' then 'closed'
    when coalesce((select u.calls from public.ai_usage u where u.day = current_date and u.feature = 'support'), 0) >= s.daily_reply_cap then 'daily_cap'
    when coalesce((select sum(u.calls) from public.ai_usage u where u.feature = 'support' and u.day >= date_trunc('month', current_date)), 0) >= s.monthly_reply_cap then 'monthly_cap'
    when private.ai_spend_this_month() >= (select g.monthly_spend_limit_usd from public.guide_settings g) then 'spend_limit'
    when (select count(*) from public.support_messages m join public.support_conversations x on x.id = m.conversation_id
      where x.member_id = c.member_id and m.author_kind = 'helper' and m.created_at > now() - interval '1 day') >= s.member_daily_cap then 'member_cap'
    when (select m.author_kind from public.support_messages m where m.conversation_id = c.id order by m.id desc limit 1) <> 'member' then 'nothing_new'
  end;
  return jsonb_build_object(
    'allowed', reason is null, 'reason', reason,
    'memberId', c.member_id,
    'firstName', (select coalesce(nullif(split_part(btrim(p.display_name), ' ', 1), ''), 'there') from public.profiles p where p.id = c.member_id),
    'helperName', s.helper_name, 'helpText', s.help_text, 'model', (private.ai_current())->>'model',
    'messages', coalesce((select jsonb_agg(jsonb_build_object('kind', m.author_kind, 'body', m.body) order by m.id) from (
      select * from public.support_messages m where m.conversation_id = c.id order by m.id desc limit 30) m), '[]'::jsonb));
end $$;

revoke all on public.ai_settings from anon, authenticated, service_role;
grant all on public.ai_settings to service_role;
revoke execute on function private.ai_current(), private.ai_settings_json() from public, anon, authenticated;
revoke execute on function public.ai_settings_status(), public.save_ai_settings(jsonb), public.ai_provider_config(), public.record_ai_usage(text, int, int)
  from public, anon, authenticated;
grant execute on function public.ai_settings_status(), public.save_ai_settings(jsonb) to authenticated;
grant execute on function public.ai_settings_status(), public.ai_provider_config(), public.record_ai_usage(text, int, int) to service_role;
