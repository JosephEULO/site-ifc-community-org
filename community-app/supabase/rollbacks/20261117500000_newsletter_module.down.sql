-- Undo 20261117500000_newsletter_module.sql. Run the push rollback (20261117510000) first. This removes the newsletter,
-- every issue and delivery record, the services' settings row and both switches. Saved Brevo and OneSignal keys are
-- removed too (their rows in Vault stay, unused), because the key rules no longer know them.
drop function if exists public.newsletter_mark(bigint, text, text, text);
drop function if exists public.newsletter_claim_batch(integer);
drop function if exists private.newsletter_finish_issues();
drop function if exists public.unsubscribe_newsletter(text);
drop function if exists public.my_newsletter_opt_in();
drop function if exists public.set_newsletter_opt_in(boolean);
drop function if exists public.cancel_newsletter(uuid);
drop function if exists public.send_newsletter(uuid);
drop function if exists public.send_newsletter_test(uuid);
drop function if exists public.delete_newsletter_draft(uuid);
drop function if exists public.save_newsletter_draft(uuid, text, text);
drop function if exists public.newsletter_admin_status();
drop function if exists private.require_newsletter_admin();
drop function if exists private.newsletter_status_json();
drop function if exists private.newsletter_audience();
drop function if exists private.newsletter_today();
drop table if exists public.newsletter_unsubscribes, public.newsletter_daily, public.newsletter_deliveries, public.newsletter_issues;
alter table public.account_settings drop column if exists newsletter_opt_in;
drop function if exists public.uptime_status_url();
drop function if exists public.save_service_settings(jsonb);
drop function if exists public.service_settings();
drop function if exists private.service_settings_json();
drop table if exists public.service_settings;
delete from public.community_modules where id in ('newsletter', 'push_notifications');
-- File 50's switch functions, as file 50 wrote them (without the newsletter and push).
create or replace function private.service_module_keys(module text) returns text[]
language sql immutable set search_path = '' as $$
  select case module
    when 'turnstile' then array['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY']
    when 'posthog' then array['POSTHOG_PROJECT_TOKEN']
    when 'realtime_video' then array['CLOUDFLARE_REALTIME_APP_ID', 'CLOUDFLARE_REALTIME_APP_SECRET']
    when 'web_analytics' then array['CLOUDFLARE_WEB_ANALYTICS_TOKEN']
  end
$$;
create or replace function private.guard_service_module() returns trigger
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
create or replace function private.service_module_key_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.community_modules m set enabled = false, updated_at = now()
    where m.enabled and m.id in ('turnstile', 'posthog', 'realtime_video', 'web_analytics') and old.name = any (private.service_module_keys(m.id));
  return old;
end $$;
create or replace function private.public_key_value(key_name text) returns text
language sql stable security definer set search_path = '' as $$
  select nullif(d.decrypted_secret, '') from public.api_keys k join vault.decrypted_secrets d on d.id = k.vault_id
  where k.name = key_name and key_name in ('TURNSTILE_SITE_KEY', 'POSTHOG_PROJECT_TOKEN', 'POSTHOG_REGION', 'CLOUDFLARE_WEB_ANALYTICS_TOKEN')
$$;
-- Their values in Vault go too (as file 50's undo does).
delete from vault.secrets v using public.api_keys k where k.vault_id = v.id and k.service in ('brevo', 'onesignal');
delete from public.api_keys where service in ('brevo', 'onesignal');
delete from public.integration_checks where service in ('brevo', 'onesignal');
-- Take the Brevo and OneSignal rows out of the key rules, keeping every other row.
do $$
declare def text;
begin
  select pg_get_functiondef('private.api_key_rule(text)'::regprocedure) into def;
  def := regexp_replace(def, ',\s*\(''BREVO_API_KEY''.*\(''ONESIGNAL_API_KEY''[^\n]*\)(\s*\) as r)', '\1');
  if position('BREVO_API_KEY' in def) > 0 then raise exception 'Couldn''t take the Brevo rows out of private.api_key_rule; do it by hand.'; end if;
  execute def;
end $$;
-- The service checks keep allowing 'brevo' and 'onesignal'; that does nothing without the rules.
