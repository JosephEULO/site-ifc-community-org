-- Undo 20261117300000_service_modules.sql. Undo 20261117320000 and 20261117310000 first. Removes the four switches and
-- their seven saved keys (the values go from Vault too).
drop function if exists public.service_config();
drop function if exists private.public_key_value(text);
drop trigger if exists service_module_key_removed on public.api_keys;
drop function if exists private.service_module_key_removed();
drop trigger if exists guard_service_module on public.community_modules;
drop function if exists private.guard_service_module();
drop function if exists private.service_module_on(text);
drop function if exists private.service_module_ready(text);
drop function if exists private.service_module_keys(text);
delete from public.community_modules where id in ('turnstile', 'posthog', 'realtime_video', 'web_analytics');
delete from vault.secrets s using public.api_keys k where s.id = k.vault_id and k.service in ('turnstile', 'posthog', 'cloudflare_realtime', 'cloudflare_web_analytics');
delete from public.api_keys where service in ('turnstile', 'posthog', 'cloudflare_realtime', 'cloudflare_web_analytics');
delete from public.integration_checks where service in ('turnstile', 'posthog', 'cloudflare_realtime', 'cloudflare_web_analytics');
alter table public.api_keys drop constraint api_keys_service_check;
alter table public.api_keys add constraint api_keys_service_check check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend', 'tmdb', 'custom'));
alter table public.integration_checks drop constraint integration_checks_service_check;
alter table public.integration_checks add constraint integration_checks_service_check check (service in ('anthropic', 'openai', 'gemini', 'cloudflare_stream', 'agora', 'zoom', 'resend', 'tmdb'));
-- private.api_key_rule keeps the six extra names: harmless, since nothing can be saved under them without the service.
