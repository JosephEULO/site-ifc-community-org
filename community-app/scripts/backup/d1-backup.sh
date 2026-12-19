#!/usr/bin/env bash
# Nightly backup of a Cloudflare D1 database: ifc-community-staging (DEV-OPS-006, owner-approved 2026-12-11) or, since
# the production cutover, ifc-community-prod. Each goes to its own fixed folder in R2 (d1-staging/ or d1-prod/).
# Run by .github/workflows/nightly-d1-backup.yml. See README.md in this folder for the token and the restore.
#
# What it does, stopping on the first error:
#   1. exports the database with `wrangler d1 export --remote` (export only: no execute, no migrations)
#   2. checks the export looks like a D1 dump, gzips it and writes SHA256SUMS
#   3. uploads <db>-YYYY-MM-DDTHHMMZ/ (<db>.sql.gz + SHA256SUMS) to R2 under R2_PREFIX/
#   4. checks both objects exist in R2 at the uploaded size (head-object), downloads them again and checks the checksums
#   5. deletes copies under R2_PREFIX/ older than RETENTION_DAYS, judged by the date in the folder name.
#      Only folders named exactly <db>-YYYY-MM-DDTHHMMZ/ directly under R2_PREFIX/ are ever deleted.
#
# Nothing it prints contains row data, credentials or the export's signed download link: wrangler's own output
# goes to a file in the temporary folder and only its lines without a URL are shown. The export lives only in that
# temporary folder (mode 700), which is removed on exit.
#
# Settings (environment):
#   CLOUDFLARE_ACCOUNT_ID    account that owns the database and the bucket. Required.
#   CLOUDFLARE_API_TOKEN     token with D1 Edit on that account (wrangler reads it). Required unless DRY_RUN=1.
#   R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
#                            R2 token with Object Read & Write on the bucket. Required unless DRY_RUN=1.
#   D1_DATABASE              ifc-community-staging (default) or ifc-community-prod; nothing else is accepted
#   R2_BUCKET                default ifc-db-backups
#   R2_PREFIX                d1-staging for staging, d1-prod for production (fixed; a different value is refused)
#   RETENTION_DAYS           default 14
#
# A remote D1 export blocks other queries to that database while it runs (Cloudflare's D1 documentation), so the
# production export pauses the live site's database for its duration: a few seconds at today's size.
#   WRANGLER                 wrangler command (default: wrangler on PATH). The workflow points it at 4.165.0.
#   DRY_RUN=1                export, check and gzip only; print what would be uploaded and deleted, change nothing.
#   FORCE=1                  take a copy even if today's (UTC) copy of this database is already in R2. Without it a
#                            second run the same day (the Worker's 07:37 dispatch and GitHub's own schedule can both
#                            fire) finds today's complete copy and stops before exporting, so production isn't paused
#                            twice.
set -euo pipefail
umask 077

: "${CLOUDFLARE_ACCOUNT_ID:?Set CLOUDFLARE_ACCOUNT_ID}"
DB="${D1_DATABASE:-ifc-community-staging}"
BUCKET="${R2_BUCKET:-ifc-db-backups}"
# Only these databases are backed up, each into its own fixed folder, so one database's pruning can never reach
# another's copies. R2_PREFIX, if given, must match.
case "$DB" in
  ifc-community-staging) want_prefix=d1-staging ;;
  ifc-community-prod) want_prefix=d1-prod ;;
  *) echo "D1_DATABASE must be ifc-community-staging or ifc-community-prod" >&2; exit 2 ;;
esac
PREFIX="${R2_PREFIX:-$want_prefix}"
[ "$PREFIX" = "$want_prefix" ] || { echo "R2_PREFIX for $DB must be $want_prefix" >&2; exit 2; }
DAYS="${RETENTION_DAYS:-14}"
DRY_RUN="${DRY_RUN:-0}"
read -r -a WRANGLER_CMD <<< "${WRANGLER:-wrangler}"

# The prefix and database name end up in delete paths, so they must be plain names.
[[ "$PREFIX" =~ ^[a-z0-9][a-z0-9-]*$ ]] || { echo "R2_PREFIX must be letters, digits and dashes" >&2; exit 2; }
[[ "$DB" =~ ^[a-z0-9][a-z0-9-]*$ ]] || { echo "D1_DATABASE must be letters, digits and dashes" >&2; exit 2; }
[[ "$DAYS" =~ ^[0-9]+$ && "$DAYS" -ge 1 ]] || { echo "RETENTION_DAYS must be a whole number of days, at least 1" >&2; exit 2; }
if [ "$DRY_RUN" != "1" ]; then
  : "${CLOUDFLARE_API_TOKEN:?Set CLOUDFLARE_API_TOKEN}" "${R2_ACCESS_KEY_ID:?Set R2_ACCESS_KEY_ID}" "${R2_SECRET_ACCESS_KEY:?Set R2_SECRET_ACCESS_KEY}"
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
stamp="$(date -u +%Y-%m-%dT%H%MZ)"
name="$DB-$stamp"
out="$work/$name"
mkdir -p "$out"

# Shows wrangler's progress lines but never a line with a link: the export result includes a signed URL that
# downloads the whole database for an hour.
show_log() { grep -v -i -E 'https?://|signed' "$1" | sed -e 's/[[:cntrl:]]\[[0-9;]*[A-Za-z]//g' || true; }

export AWS_ACCESS_KEY_ID="${R2_ACCESS_KEY_ID:-}" AWS_SECRET_ACCESS_KEY="${R2_SECRET_ACCESS_KEY:-}" AWS_DEFAULT_REGION=auto
# No --only-show-errors: `aws s3 ls` has never accepted it ("Unknown options", OPS-010), and the shared array put it on
# every listing, which then failed unseen. Commands here use only options every aws CLI v1 and v2 accepts; cp and rm
# send their progress lines (stdout) to /dev/null and keep their errors (stderr).
endpoint="https://$CLOUDFLARE_ACCOUNT_ID.r2.cloudflarestorage.com"
s3=(aws s3 --endpoint-url "$endpoint")
s3api=(aws s3api --endpoint-url "$endpoint")

# Shows an aws error without the endpoint (it names the account): links become <url>.
show_err() { sed -E -e 's#https?://[^[:space:]"]*#<url>#g' "$1" >&2 || true; }

# Prints the listing of an R2 path. `aws s3 ls` exits 1 with no output and no error when nothing is under the path
# (a first run), which is an empty listing. Any other failure (an unknown option, credentials, network) returns 1
# after printing the error, so callers must run it as `x="$(s3_ls ...)"` (set -e stops the script there).
s3_ls() {
  local rc=0
  "${s3[@]}" ls "$1" > "$work/ls.out" 2> "$work/ls.err" || rc=$?
  if [ "$rc" -ne 0 ] && ! { [ "$rc" -eq 1 ] && [ ! -s "$work/ls.out" ] && [ ! -s "$work/ls.err" ]; }; then
    show_err "$work/ls.err"
    echo "::error::Listing ${1#s3://} in R2 failed (aws exit $rc)" >&2
    return 1
  fi
  cat "$work/ls.out"
}
# Copies one file to or from R2; stops the script on any failure.
s3_cp() {
  "${s3[@]}" cp "$1" "$2" > /dev/null 2> "$work/cp.err" || {
    show_err "$work/cp.err"; echo "::error::Copy ${1#s3://} -> ${2#s3://} failed" >&2; exit 1; }
}

if [ "$DRY_RUN" != "1" ]; then
  aws_version="$(aws --version 2>&1 | head -1)" || { echo "::error::aws CLI not found" >&2; exit 1; }
  echo "aws CLI: $aws_version"
fi

# Already backed up today? A complete copy (the dump and SHA256SUMS) of this database dated today (UTC) means done.
# A listing that fails stops the run: R2 that can't be listed can't be trusted to take the upload either.
if [ "$DRY_RUN" != "1" ] && [ "${FORCE:-0}" != "1" ]; then
  today="$(date -u +%Y-%m-%d)"
  listing="$(s3_ls "s3://$BUCKET/$PREFIX/")"
  while read -r dir; do
    if [[ "$dir" =~ ^$DB-${today}T[0-9]{4}Z/$ ]]; then
      inner="$(s3_ls "s3://$BUCKET/$PREFIX/$dir")"
      files="$(awk '{ print $NF }' <<< "$inner" | grep -c -x -E "$DB\.sql\.gz|SHA256SUMS" || true)"
      if [ "$files" = 2 ]; then
        echo "Today's copy of $DB is already in R2 ($PREFIX/$dir): nothing to do. Set FORCE=1 to take another."
        exit 0
      fi
    fi
  done < <(awk '$1 == "PRE" { print $2 }' <<< "$listing")
fi

echo "1. Exporting $DB (remote, read only)"
if ! (cd "$work" && WRANGLER_SEND_METRICS=false "${WRANGLER_CMD[@]}" d1 export "$DB" --remote --output "$out/$DB.sql" \
      > "$work/wrangler.log" 2>&1 < /dev/null); then
  show_log "$work/wrangler.log"
  echo "::error::wrangler d1 export failed" >&2
  exit 1
fi
show_log "$work/wrangler.log"

echo "2. Checking and compressing the export"
sql="$out/$DB.sql"
[ -s "$sql" ] || { echo "::error::The export is empty" >&2; exit 1; }
tables="$(grep -c -E '^CREATE TABLE' "$sql" || true)"
inserts="$(grep -c -E '^INSERT INTO' "$sql" || true)"
[ "$tables" -gt 0 ] || { echo "::error::The export has no CREATE TABLE statements" >&2; exit 1; }
gzip -9 -n "$sql"
gzip -t "$sql.gz"
(cd "$out" && sha256sum "$DB.sql.gz" > SHA256SUMS)
echo "Export: $tables tables, $inserts row statements, $(du -h "$sql.gz" | cut -f1) compressed"

dest="s3://$BUCKET/$PREFIX/$name/"

if [ "$DRY_RUN" = "1" ]; then
  echo "3. DRY RUN: would upload $DB.sql.gz and SHA256SUMS to $dest, check them, then prune $PREFIX/ to $DAYS days"
  exit 0
fi

echo "3. Uploading to R2 ($BUCKET/$PREFIX/$name/)"
s3_cp "$out/$DB.sql.gz" "$dest$DB.sql.gz"
s3_cp "$out/SHA256SUMS" "${dest}SHA256SUMS"

echo "4. Checking the copy in R2"
# Each object must exist (head-object) at the size uploaded, then both are downloaded again and checksummed.
verified=0
for f in "$DB.sql.gz" SHA256SUMS; do
  want="$(stat -c %s "$out/$f")"
  got="$("${s3api[@]}" head-object --bucket "$BUCKET" --key "$PREFIX/$name/$f" --query ContentLength --output text \
        2> "$work/head.err")" || {
    show_err "$work/head.err"; echo "::error::$PREFIX/$name/$f is missing from R2 after the upload" >&2; exit 1; }
  [ "$got" = "$want" ] || { echo "::error::$PREFIX/$name/$f in R2 is '$got' bytes, uploaded $want" >&2; exit 1; }
done
check="$work/check"
mkdir -p "$check"
s3_cp "$dest$DB.sql.gz" "$check/$DB.sql.gz"
s3_cp "${dest}SHA256SUMS" "$check/SHA256SUMS"
(cd "$check" && sha256sum -c SHA256SUMS --quiet) || { echo "::error::The copy in R2 fails its checksum" >&2; exit 1; }
gzip -t "$check/$DB.sql.gz" || { echo "::error::The copy in R2 is not valid gzip" >&2; exit 1; }
verified=1
echo "Verified in R2: $DB.sql.gz and SHA256SUMS present, sizes match, checksum ok"

echo "5. Removing copies older than $DAYS days from $PREFIX/"
cutoff="$(date -u -d "-$DAYS days" +%Y-%m-%d)"
pattern="^$DB-([0-9]{4}-[0-9]{2}-[0-9]{2})T[0-9]{4}Z/\$"
removed=0
listing="$(s3_ls "s3://$BUCKET/$PREFIX/")"
while read -r dir; do
  if [[ "$dir" =~ $pattern ]] && [[ "${BASH_REMATCH[1]}" < "$cutoff" ]] && [ "$dir" != "$name/" ]; then
    "${s3[@]}" rm --recursive "s3://$BUCKET/$PREFIX/$dir" > /dev/null 2> "$work/rm.err" || {
      show_err "$work/rm.err"; echo "::error::Removing $PREFIX/$dir failed" >&2; exit 1; }
    echo "Removed $PREFIX/$dir"
    removed=$((removed + 1))
  fi
done < <(awk '$1 == "PRE" { print $2 }' <<< "$listing")
[ "$verified" = 1 ] || { echo "::error::The copy was not verified" >&2; exit 1; }
echo "Done: saved $PREFIX/$name/, removed $removed old copies"
