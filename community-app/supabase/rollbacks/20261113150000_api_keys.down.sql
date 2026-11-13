-- Undo the API keys change (20261113150000_api_keys). Removes the saved keys, their Vault values and the connection
-- checks; the Edge Functions go back to reading only their Supabase secrets. Audit log lines stay.
delete from vault.secrets s where s.id in (select k.vault_id from public.api_keys k) or s.name like 'ifc\_key\_%';
drop function if exists public.record_integration_check(text, boolean, text);
drop function if exists public.api_key_values(text[]);
drop function if exists public.remove_api_key(text);
drop function if exists public.save_api_key(text, text, boolean);
drop function if exists public.api_keys_status();
drop function if exists private.api_keys_status_json();
drop table if exists public.integration_checks, public.api_keys;
drop function if exists private.api_key_name_reserved(text);
drop function if exists private.api_key_rule(text);
