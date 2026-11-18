#!/usr/bin/env bash
# Restores a backup made by backup.sh into an EMPTY Supabase project (or any PostgreSQL that has
# Supabase's auth schema). Steps, each one stops on the first error:
#   1. check the backup's checksums
#   2. create our tables, rules and functions from supabase/migrations (the versioned source)
#   3. clear the starting rows those migrations add, then load every row from the backup,
#      sign-in accounts included, with triggers paused so nothing runs twice
#   4. compare row counts with the ones recorded at backup time
#
# Usage: TARGET_DB_URL=postgresql://... scripts/backup/restore.sh backups/ifc-2026-11-12T0300Z
# Never point TARGET_DB_URL at the live database: step 3 deletes its starting rows.
set -euo pipefail

backup="${1:?Give the backup folder, e.g. backups/ifc-2026-11-12T0300Z}"
: "${TARGET_DB_URL:?Set TARGET_DB_URL to the connection string of the new, empty project}"
here="$(cd "$(dirname "$0")/../.." && pwd)"
psql_t=(psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -q)

echo "1. Checking the backup"
(cd "$backup" && sha256sum -c SHA256SUMS --quiet)

if [ "$("${psql_t[@]}" -tAc "select count(*) from pg_tables where schemaname = 'public' and tablename = 'profiles'")" != "0" ]; then
  echo "The target already has our tables. Restore only into a new, empty project." >&2
  exit 1
fi

echo "2. Creating tables, access rules and functions from the migrations"
for f in "$here"/supabase/migrations/*.sql; do "${psql_t[@]}" -f "$f"; done

echo "3. Loading the data"
{
  echo "begin;"
  # Milestone 9b's migration makes the AI guide's account (and its settings row); the backup holds both.
  # The custom guides change adds the engagement guide's account and both guides' rows; the backup holds them too.
  echo "delete from public.guide_settings; do \$\$ begin if to_regclass('public.guides') is not null then delete from public.guides; end if; end \$\$;"
  echo "delete from auth.users where id in ('a1de0000-0000-4000-8000-000000000001', 'a1de0000-0000-4000-8000-000000000002');"
  echo "set session_replication_role = replica;"
  # The reference-data migration adds the same starting rows the backup holds.
  echo "truncate public.space_modules, public.spaces, public.module_access, public.community_modules, public.roles, public.departments, public.role_categories, public.site_images, public.billing_settings, public.tier_plans, public.retention_settings, public.support_settings, public.discovery_settings, public.resource_categories, public.live_settings, public.fiscal_settings, public.directory_settings, public.demo_settings cascade;"
  # The distributor report card adds its distribution guide row, which a backup made after it holds too.
  echo "do \$\$ begin if to_regclass('public.report_card_guide') is not null then delete from public.report_card_guide; end if; end \$\$;"
  # The front site sections (file 70) add their one settings row, which a backup made after it holds too.
  echo "do \$\$ begin if to_regclass('public.front_site_settings') is not null then delete from public.front_site_settings; end if; end \$\$;"
  # The API keys change adds the AI provider's settings row, which a backup made after it holds too.
  echo "do \$\$ begin if to_regclass('public.ai_settings') is not null then delete from public.ai_settings; end if; end \$\$;"
  # The media migration adds the storage buckets, which the backup holds too (with their files' rows).
  echo "do \$\$ begin if to_regclass('storage.buckets') is not null then perform set_config('storage.allow_delete_query', 'true', true); delete from storage.buckets where id in ('incoming', 'post-images', 'portfolio', 'pictures', 'originals', 'resources', 'challenge-scripts'); end if; end \$\$;"
  # The newsletter module adds the outside services' settings row, which a backup made after it holds too.
  echo "do \$\$ begin if to_regclass('public.service_settings') is not null then delete from public.service_settings; end if; end \$\$;"
  # The Languages module adds the site's language settings row, which a backup made after it holds too.
  echo "do \$\$ begin if to_regclass('public.language_settings') is not null then delete from public.language_settings; end if; end \$\$;"
  # A newer pg_dump (17 and up) writes "SET transaction_timeout", which an older server rejects; it only resets a
  # session setting, so leaving it out is safe.
  gunzip -c "$backup/data.sql.gz" | sed '/^SET transaction_timeout = /d'
  # The Stripe keys live in Supabase Vault, which backups leave out: the Super Admin pastes them again after a restore.
  # So do the keys saved in Admin, API keys: they're entered again too (the functions use their server secrets meanwhile).
  echo "do \$\$ begin if to_regclass('public.api_keys') is not null then delete from public.api_keys; delete from public.integration_checks; end if; end \$\$;"
  # A backup made before the AI provider setting has no row for it: start from the defaults.
  echo "do \$\$ begin if to_regclass('public.ai_settings') is not null then insert into public.ai_settings default values on conflict do nothing; end if; end \$\$;"
  # A backup made before the newsletter module has no settings row for it: start from the defaults.
  echo "do \$\$ begin if to_regclass('public.service_settings') is not null then insert into public.service_settings default values on conflict do nothing; end if; end \$\$;"
  # A backup made before the Languages module has no settings row for it: start from the defaults.
  echo "do \$\$ begin if to_regclass('public.language_settings') is not null then insert into public.language_settings default values on conflict do nothing; end if; end \$\$;"
  echo "update public.billing_settings set stripe_secret_vault_id = null, stripe_secret_hint = null, stripe_webhook_vault_id = null, stripe_webhook_hint = null, stripe_connected_at = null, stripe_check_at = null, stripe_check_ok = null, stripe_check_message = null;"
  echo "set session_replication_role = origin;"
  echo "commit;"
} | "${psql_t[@]}" > /dev/null

echo "4. Comparing row counts"
now="$("${psql_t[@]}" -tAc "select 'profiles=' || (select count(*) from public.profiles) || ' posts=' || (select count(*) from public.posts) || ' lab_applications=' || (select count(*) from public.lab_applications)")"
before="$(cat "$backup/COUNTS")"
if [ "$now" != "$before" ]; then
  echo "Counts differ. Backup: $before. Restored: $now" >&2
  exit 1
fi
echo "Restored: $now"
