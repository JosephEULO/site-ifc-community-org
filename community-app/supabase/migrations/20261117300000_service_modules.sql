-- Free services as modules (Joey, 2026-11-16: "set up the top 3 free services": Cloudflare Turnstile, PostHog and
-- Cloudflare Realtime; then "Let's do all 9", which adds Cloudflare Web Analytics here). This file adds what they share; 20261117310000_turnstile_human_pass.sql and
-- 20261117320000_realtime_meetings.sql add each one's own parts.
--
--   1. Their keys in Admin, API keys (Supabase Vault, as every other key): Turnstile's site key and secret key, PostHog's
--      project token and region, Cloudflare Realtime's app ID and app secret, Cloudflare Web Analytics' site token.
--   2. Four switches in Admin, Modules, all off: turnstile, posthog, realtime_video, web_analytics. A switch can only be turned on once
--      its keys are saved, and removing one of its keys turns it off again.
--   3. public.service_config(): what the browser needs, for everyone: whether each module is on, Turnstile's site key,
--      PostHog's project token and region, and Web Analytics' site token. Those are public values made to sit in web pages; the secrets
--      (Turnstile's secret key, Realtime's app secret) never leave the server.
-- Rollback: supabase/rollbacks/20261117300000_service_modules.down.sql

-- 1. The keys ---------------------------------------------------------------------------------------------------------

alter table public.api_keys drop constraint api_keys_service_check;
alter table public.api_keys add constraint api_keys_service_check check (service in (
  'anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend', 'tmdb', 'turnstile', 'posthog', 'cloudflare_realtime', 'cloudflare_web_analytics', 'custom'));
alter table public.integration_checks drop constraint integration_checks_service_check;
alter table public.integration_checks add constraint integration_checks_service_check check (service in (
  'anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend', 'tmdb', 'turnstile', 'posthog', 'cloudflare_realtime', 'cloudflare_web_analytics'));

-- Every built-in key, as before, plus the seven new ones at the end.
create or replace function private.api_key_rule(key_name text) returns table (service text, pattern text, problem text)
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
    ('ZOOM_VIDEO_SDK_KEY', 'zoom', '^[A-Za-z0-9_-]{16,64}$', 'The Zoom Video SDK key is 16 to 64 letters and digits, from the Video SDK app.'),
    ('ZOOM_VIDEO_SDK_SECRET', 'zoom', '^[A-Za-z0-9_-]{24,128}$', 'The Zoom Video SDK secret is 24 to 128 letters and digits, from the Video SDK app.'),
    ('ZOOM_MEETING_SDK_KEY', 'zoom', '^[A-Za-z0-9_-]{16,64}$', 'The Zoom Meeting SDK client ID is 16 to 64 letters and digits, from the Meeting SDK app.'),
    ('ZOOM_MEETING_SDK_SECRET', 'zoom', '^[A-Za-z0-9_-]{24,128}$', 'The Zoom Meeting SDK client secret is 24 to 128 letters and digits, from the Meeting SDK app.'),
    ('OPENAI_API_KEY', 'openai', '^sk-[A-Za-z0-9_-]{20,250}$', 'An OpenAI API key starts with sk-.'),
    ('GEMINI_API_KEY', 'gemini', '^AIza[0-9A-Za-z_-]{35}$', 'A Gemini API key starts with AIza and is 39 characters long.'),
    ('RESEND_API_KEY', 'resend', '^re_[A-Za-z0-9_]{10,200}$', 'A Resend API key starts with re_.'),
    ('EMAIL_FROM', 'resend', '^([^<>@]{1,80} <)?[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}>?$', 'Write the sender like Indie Film Lab <lab@theindiefilmcollective.org>.'),
    ('TMDB_API_KEY', 'tmdb', '^([a-f0-9]{32}|eyJ[A-Za-z0-9._-]{100,})$', 'Paste the TMDB API key (32 letters and digits) or the API read access token (it starts with eyJ).'),
    ('EMAIL_REPLY_TO', 'resend', '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$', 'The reply-to is one email address.'),
    ('TURNSTILE_SITE_KEY', 'turnstile', '^0x[A-Za-z0-9_-]{16,80}$', 'A Turnstile site key starts with 0x, as Cloudflare shows it.'),
    ('TURNSTILE_SECRET_KEY', 'turnstile', '^0x[A-Za-z0-9_-]{16,120}$', 'A Turnstile secret key starts with 0x, as Cloudflare shows it.'),
    ('POSTHOG_PROJECT_TOKEN', 'posthog', '^phc_[A-Za-z0-9]{20,100}$', 'A PostHog project token starts with phc_.'),
    ('POSTHOG_REGION', 'posthog', '^(us|eu)$', 'Choose US or EU, the region you picked when you signed up for PostHog.'),
    ('CLOUDFLARE_REALTIME_APP_ID', 'cloudflare_realtime', '^[a-f0-9]{32}$', 'The Realtime App ID is 32 letters and digits (a to f, 0 to 9).'),
    ('CLOUDFLARE_REALTIME_APP_SECRET', 'cloudflare_realtime', '^[A-Za-z0-9_-]{32,200}$', 'Paste the Realtime App Secret as Cloudflare shows it.'),
    ('CLOUDFLARE_WEB_ANALYTICS_TOKEN', 'cloudflare_web_analytics', '^[A-Za-z0-9]{16,64}$', 'Paste only the token from the Web Analytics snippet: the letters and digits after "token":, without the quotes.')
  ) as r (name, service, pattern, problem)
  where r.name = key_name
$$;

-- 2. The switches -------------------------------------------------------------------------------------------------------

insert into public.community_modules (id, enabled) values ('turnstile', false), ('posthog', false), ('realtime_video', false), ('web_analytics', false)
  on conflict (id) do nothing;

-- The keys each module needs before it can be switched on (PostHog's region is optional: US unless saved).
create function private.service_module_keys(module text) returns text[]
language sql immutable set search_path = '' as $$
  select case module
    when 'turnstile' then array['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY']
    when 'posthog' then array['POSTHOG_PROJECT_TOKEN']
    when 'realtime_video' then array['CLOUDFLARE_REALTIME_APP_ID', 'CLOUDFLARE_REALTIME_APP_SECRET']
    when 'web_analytics' then array['CLOUDFLARE_WEB_ANALYTICS_TOKEN']
  end
$$;

-- Every key the module needs is saved, with a value.
create function private.service_module_ready(module text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.service_module_keys(module) is not null and not exists (
    select 1 from unnest(private.service_module_keys(module)) as need (name)
    where not exists (select 1 from public.api_keys k join vault.decrypted_secrets d on d.id = k.vault_id
                      where k.name = need.name and coalesce(d.decrypted_secret, '') <> ''))
$$;

-- On, and its keys saved: what the site and the server functions go by.
create function private.service_module_on(module text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.enabled from public.community_modules m where m.id = module), false) and private.service_module_ready(module)
$$;

-- A module that needs keys can't be switched on without them.
create function private.guard_service_module() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.enabled and not old.enabled and private.service_module_keys(new.id) is not null and not private.service_module_ready(new.id) then
    raise exception '%', case new.id
      when 'turnstile' then 'Save the Turnstile site key and secret key in Admin, API keys first.'
      when 'posthog' then 'Save the PostHog project token in Admin, API keys first.'
      when 'web_analytics' then 'Save the Cloudflare Web Analytics site token in Admin, API keys first.'
      else 'Save the Cloudflare Realtime app ID and app secret in Admin, API keys first.' end;
  end if;
  return new;
end $$;
create trigger guard_service_module before update of enabled on public.community_modules for each row execute function private.guard_service_module();

-- Removing one of a module's keys switches the module off (its other settings stay).
create function private.service_module_key_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.community_modules m set enabled = false, updated_at = now()
    where m.enabled and m.id in ('turnstile', 'posthog', 'realtime_video', 'web_analytics') and old.name = any (private.service_module_keys(m.id));
  return old;
end $$;
create trigger service_module_key_removed after delete on public.api_keys for each row execute function private.service_module_key_removed();

-- 3. What the browser needs -----------------------------------------------------------------------------------------------

create function private.public_key_value(key_name text) returns text
language sql stable security definer set search_path = '' as $$
  select nullif(d.decrypted_secret, '') from public.api_keys k join vault.decrypted_secrets d on d.id = k.vault_id
  where k.name = key_name and key_name in ('TURNSTILE_SITE_KEY', 'POSTHOG_PROJECT_TOKEN', 'POSTHOG_REGION', 'CLOUDFLARE_WEB_ANALYTICS_TOKEN')
$$;

-- For everyone, visitors too: the sign-in page shows Turnstile and every page may load PostHog.
create function public.service_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'turnstile', jsonb_build_object('on', private.service_module_on('turnstile'),
      'siteKey', case when private.service_module_on('turnstile') then private.public_key_value('TURNSTILE_SITE_KEY') end),
    'posthog', jsonb_build_object('on', private.service_module_on('posthog'),
      'token', case when private.service_module_on('posthog') then private.public_key_value('POSTHOG_PROJECT_TOKEN') end,
      'region', coalesce(private.public_key_value('POSTHOG_REGION'), 'us')),
    'realtime', jsonb_build_object('on', private.service_module_on('realtime_video')),
    'webAnalytics', jsonb_build_object('on', private.service_module_on('web_analytics'),
      'token', case when private.service_module_on('web_analytics') then private.public_key_value('CLOUDFLARE_WEB_ANALYTICS_TOKEN') end))
$$;

revoke execute on function private.service_module_keys(text), private.service_module_ready(text), private.service_module_on(text),
  private.public_key_value(text), private.guard_service_module(), private.service_module_key_removed() from public, anon, authenticated;
revoke execute on function public.service_config() from public;
grant execute on function public.service_config() to anon, authenticated, service_role;
