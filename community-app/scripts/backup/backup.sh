#!/usr/bin/env bash
# Nightly backup of the Supabase database (Joey, 2026-11-12: Supabase, with a nightly copy on
# Hostinger, keeping 30 days).
#
# Makes one dated folder with:
#   data.sql.gz     every row of our tables and of Supabase's sign-in tables (auth), so logins
#                   come back on restore
#   schema.sql.gz   the full structure, as a safety net in case migrations and the live database
#                   ever drift apart
#   SHA256SUMS      checksums, checked before any restore
# then, when Hostinger details are set, copies the folder there over SSH and deletes copies
# older than RETENTION_DAYS (30) on both sides.
#
# Needs: pg_dump and psql at least as new as the database (17 for a new Supabase project),
# gzip, sha256sum, and rsync + ssh for the upload.
#
# Settings (environment):
#   SOURCE_DB_URL      Supabase connection string (session pooler, port 5432), with the database
#                      password. Required.
#   BACKUP_DIR         local folder for backups (default ./backups)
#   RETENTION_DAYS     how many days to keep (default 30)
#   HOSTINGER_HOST, HOSTINGER_PORT (default 22), HOSTINGER_USER, HOSTINGER_PATH,
#   HOSTINGER_SSH_KEY  path to the private key file. Leave HOSTINGER_HOST unset to keep the
#                      backup local only (testing).
#   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PREFIX
#                      Cloudflare R2 (Joey, 2026-11-16: nightly copies in R2, 14 days). Leave
#                      R2_BUCKET unset to skip. Needs the aws CLI. R2_PREFIX keeps each database
#                      apart (staging, dev). R2_RETENTION_DAYS (default 14) days are kept there.
set -euo pipefail

: "${SOURCE_DB_URL:?Set SOURCE_DB_URL to the Supabase database connection string}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
stamp="$(date -u +%Y-%m-%dT%H%MZ)"
out="$BACKUP_DIR/ifc-$stamp"
mkdir -p "$out"

# Supabase's own bookkeeping tables already exist in a fresh project, so they're left out.
exclude=(
  --exclude-table-data='auth.schema_migrations'
  --exclude-table-data='storage.migrations'
  --exclude-table-data='supabase_migrations.*'
)
schemas=(--schema=public --schema=private --schema=auth)
if [ "$(psql "$SOURCE_DB_URL" -tAc "select count(*) from pg_namespace where nspname = 'storage'")" = "1" ]; then
  schemas+=(--schema=storage)
fi

echo "Backing up to $out"
pg_dump "$SOURCE_DB_URL" --data-only --no-owner --no-privileges "${schemas[@]}" "${exclude[@]}" | gzip -9 > "$out/data.sql.gz"
pg_dump "$SOURCE_DB_URL" --schema-only --no-owner --no-privileges --schema=public --schema=private | gzip -9 > "$out/schema.sql.gz"
psql "$SOURCE_DB_URL" -tAc "select 'profiles=' || (select count(*) from public.profiles) || ' posts=' || (select count(*) from public.posts) || ' lab_applications=' || (select count(*) from public.lab_applications)" > "$out/COUNTS"
(cd "$out" && sha256sum data.sql.gz schema.sql.gz COUNTS > SHA256SUMS)

# A backup that can't be read is no backup.
gzip -t "$out/data.sql.gz" "$out/schema.sql.gz"
echo "Saved: $(du -sh "$out" | cut -f1), $(cat "$out/COUNTS")"

if [ -n "${HOSTINGER_HOST:-}" ]; then
  : "${HOSTINGER_USER:?}" "${HOSTINGER_PATH:?}" "${HOSTINGER_SSH_KEY:?}"
  port="${HOSTINGER_PORT:-22}"
  ssh_cmd=(ssh -i "$HOSTINGER_SSH_KEY" -p "$port" -o BatchMode=yes -o StrictHostKeyChecking=yes)
  "${ssh_cmd[@]}" "$HOSTINGER_USER@$HOSTINGER_HOST" "mkdir -p '$HOSTINGER_PATH'"
  rsync -a -e "${ssh_cmd[*]}" "$out" "$HOSTINGER_USER@$HOSTINGER_HOST:$HOSTINGER_PATH/"
  # Check the copy arrived whole, then prune old copies there.
  "${ssh_cmd[@]}" "$HOSTINGER_USER@$HOSTINGER_HOST" "cd '$HOSTINGER_PATH/ifc-$stamp' && sha256sum -c SHA256SUMS --quiet"
  "${ssh_cmd[@]}" "$HOSTINGER_USER@$HOSTINGER_HOST" "find '$HOSTINGER_PATH' -maxdepth 1 -name 'ifc-*' -type d -mtime +$RETENTION_DAYS -exec rm -rf {} +"
  echo "Copied to Hostinger and checked"
fi

if [ -n "${R2_BUCKET:-}" ]; then
  : "${R2_ACCOUNT_ID:?}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}"
  prefix="${R2_PREFIX:-backups}"
  export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION=auto
  s3=(aws s3 --endpoint-url "https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com" --only-show-errors)
  "${s3[@]}" cp --recursive "$out" "s3://$R2_BUCKET/$prefix/ifc-$stamp/"
  # Check the copy arrived whole: download it again and compare the checksums.
  check="$(mktemp -d)"
  "${s3[@]}" cp --recursive "s3://$R2_BUCKET/$prefix/ifc-$stamp/" "$check/"
  (cd "$check" && sha256sum -c SHA256SUMS --quiet)
  rm -rf "$check"
  # Prune copies older than R2_RETENTION_DAYS (14), judged by the date in the folder name.
  cutoff="$(date -u -d "-${R2_RETENTION_DAYS:-14} days" +%Y-%m-%d)"
  "${s3[@]}" ls "s3://$R2_BUCKET/$prefix/" | awk '$1 == "PRE" { print $2 }' | while read -r dir; do
    day="${dir#ifc-}"; day="${day:0:10}"
    if [[ "$dir" == ifc-* && "$day" < "$cutoff" ]]; then "${s3[@]}" rm --recursive "s3://$R2_BUCKET/$prefix/$dir"; fi
  done
  echo "Copied to R2 ($R2_BUCKET/$prefix) and checked"
fi

find "$BACKUP_DIR" -maxdepth 1 -name 'ifc-*' -type d -mtime +"$RETENTION_DAYS" -exec rm -rf {} +
# Admin > Health shows the last good backup (milestone 7). Older databases without the function just skip this.
psql "$SOURCE_DB_URL" -qtAc "select public.record_backup(true, 'Saved ifc-$stamp')" > /dev/null 2>&1 || true
echo "$out"
