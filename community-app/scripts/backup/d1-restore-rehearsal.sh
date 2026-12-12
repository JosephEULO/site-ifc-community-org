#!/usr/bin/env bash
# Restore rehearsal (DEV-PROD-001 Phase 2): load one nightly D1 backup of ifc-community-staging into the EMPTY
# database ifc-community-rehearsal. Run by .github/workflows/restore-d1-rehearsal.yml. See README.md in this folder.
#
# What it does, stopping on the first error:
#   1. downloads d1-staging/<BACKUP_FOLDER>/ (ifc-community-staging.sql.gz + SHA256SUMS) from the R2 bucket
#   2. checks it with `sha256sum -c SHA256SUMS` (the dump must be listed there) and gunzips it
#   3. asks the target what it holds and refuses unless it has no user objects at all (only _cf_* and sqlite_*
#      internals), so it can never write over a database that already has data
#   4. loads the dump with `wrangler d1 execute <target> --remote --file` (no migrations: the dump holds the schema)
#   5. prints the row count of every table: table name and number only
#
# The target is hard-coded below and is never read from the environment or an input. Nothing printed contains SQL,
# row data, credentials or links: wrangler's output goes to files in the temporary folder (mode 700, removed on exit)
# and only its lines without a link, a quote or an SQL keyword are shown.
#
# Settings (environment):
#   BACKUP_FOLDER            e.g. ifc-community-staging-2026-12-12T0829Z. Required, checked against the exact pattern.
#   CLOUDFLARE_ACCOUNT_ID    account that owns the database and the bucket. Required.
#   CLOUDFLARE_API_TOKEN     token with D1 Edit on that account (wrangler reads it). Required.
#   R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
#                            R2 token with Object Read on the bucket. Required.
#   WRANGLER                 wrangler command (default: wrangler on PATH). The workflow points it at 4.165.0.
set -euo pipefail
umask 077

readonly TARGET=ifc-community-rehearsal
readonly SOURCE_DB=ifc-community-staging
readonly BUCKET=ifc-db-backups
readonly PREFIX=d1-staging

: "${BACKUP_FOLDER:?Set BACKUP_FOLDER}" "${CLOUDFLARE_ACCOUNT_ID:?Set CLOUDFLARE_ACCOUNT_ID}"
: "${CLOUDFLARE_API_TOKEN:?Set CLOUDFLARE_API_TOKEN}" "${R2_ACCESS_KEY_ID:?Set R2_ACCESS_KEY_ID}" "${R2_SECRET_ACCESS_KEY:?Set R2_SECRET_ACCESS_KEY}"
[[ "$BACKUP_FOLDER" =~ ^ifc-community-staging-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{4}Z$ ]] \
  || { echo "::error::backup_folder must look like ifc-community-staging-YYYY-MM-DDTHHMMZ" >&2; exit 2; }
read -r -a WRANGLER_CMD <<< "${WRANGLER:-wrangler}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
dl="$work/download"
mkdir -p "$dl"

# Wrangler lines safe to show: no links, no quotes (SQL literals), no SQL statements, no control codes, cut short.
show_log() {
  sed -e 's/[[:cntrl:]]\[[0-9;]*[A-Za-z]//g' "$1" \
    | grep -v -i -E "https?://|signed|['\"\`]|\b(insert|values|create|update|delete|select|pragma)\b" \
    | cut -c1-200 || true
}
# wrangler <log name> <args...>: runs wrangler from the empty temporary folder (no wrangler config there), stdout to
# $work/<name>.out and stderr to $work/<name>.log. Neither is printed here.
wr() {
  local name=$1; shift
  (cd "$work" && WRANGLER_SEND_METRICS=false "${WRANGLER_CMD[@]}" "$@" > "$work/$name.out" 2> "$work/$name.log" < /dev/null)
}
# query <name> <sql>: one read-only query on the target; prints the results array as JSON lines.
query() {
  if ! wr "$1" d1 execute "$TARGET" --remote --json --command "$2"; then
    show_log "$work/$1.log"; show_log "$work/$1.out"
    echo "::error::Could not query $TARGET" >&2
    return 1
  fi
  sed -n '/^\[/,$p' "$work/$1.out" | jq -c 'if (.[0].success == true) then .[0].results[] else error("query failed") end'
}
secs() { echo $(( $(date +%s) - $1 )); }

export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION=auto
s3=(aws s3 --endpoint-url "https://$CLOUDFLARE_ACCOUNT_ID.r2.cloudflarestorage.com" --only-show-errors)
gz="$SOURCE_DB.sql.gz"
sql="$work/$SOURCE_DB.sql"

echo "1. Downloading $PREFIX/$BACKUP_FOLDER/ from R2"
t0=$(date +%s)
"${s3[@]}" cp "s3://$BUCKET/$PREFIX/$BACKUP_FOLDER/$gz" "$dl/$gz"
"${s3[@]}" cp "s3://$BUCKET/$PREFIX/$BACKUP_FOLDER/SHA256SUMS" "$dl/SHA256SUMS"
t_download=$(secs "$t0")

echo "2. Checking the checksum and unpacking"
t0=$(date +%s)
grep -q -E "^[0-9a-f]{64} [ *]$gz\$" "$dl/SHA256SUMS" || { echo "::error::SHA256SUMS does not list $gz" >&2; exit 1; }
(cd "$dl" && sha256sum -c SHA256SUMS --quiet) || { echo "::error::Checksum mismatch: refusing to load" >&2; exit 1; }
gzip -t "$dl/$gz"
gunzip -c "$dl/$gz" > "$sql"
rm -f "$dl/$gz"
[ -s "$sql" ] || { echo "::error::The dump is empty" >&2; exit 1; }
tables_in_dump="$(grep -c -E '^CREATE TABLE' "$sql" || true)"
[ "$tables_in_dump" -gt 0 ] || { echo "::error::The dump has no CREATE TABLE statements" >&2; exit 1; }
t_check=$(secs "$t0")
size_bytes=$(stat -c %s "$sql")
echo "Dump: $size_bytes bytes ($(du -h "$sql" | cut -f1)), $tables_in_dump tables"

echo "3. Checking that $TARGET is empty"
existing="$(query empty "SELECT type, name FROM sqlite_master WHERE type IN ('table','view','index','trigger') AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'")" || exit 1
if [ -n "$existing" ]; then
  echo "::error::$TARGET already holds $(printf '%s\n' "$existing" | grep -c .) schema objects: refusing to load over it" >&2
  exit 1
fi
echo "$TARGET has no user tables"

echo "4. Loading the dump into $TARGET (remote)"
t0=$(date +%s)
if ! wr load d1 execute "$TARGET" --remote --yes --file "$sql"; then
  show_log "$work/load.log"; show_log "$work/load.out"
  echo "::error::Loading into $TARGET failed after $(secs "$t0")s" >&2
  exit 1
fi
t_load=$(secs "$t0")
show_log "$work/load.out"
rm -f "$sql"

echo "5. Row counts in $TARGET"
names="$(query tables "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY name" | jq -r '.name')" || exit 1
[ -n "$names" ] || { echo "::error::$TARGET has no tables after the load" >&2; exit 1; }
union=""
while IFS= read -r t; do
  lit=${t//\'/\'\'}
  ident=${t//\"/\"\"}
  union+="${union:+ UNION ALL }SELECT '$lit' AS t, COUNT(*) AS n FROM \"$ident\""
done <<< "$names"
counts="$(query counts "$union")" || exit 1
printf '%s\n' "$counts" | jq -r '"\(.t)\t\(.n)"' | awk -F '\t' '{ printf "%-40s %s\n", $1, $2 }'
total_tables=$(printf '%s\n' "$counts" | grep -c .)
total_rows=$(printf '%s\n' "$counts" | jq -s 'map(.n) | add')

echo "Done: loaded $BACKUP_FOLDER into $TARGET: $size_bytes bytes, $total_tables tables, $total_rows rows."
echo "Seconds: download ${t_download}, check ${t_check}, load ${t_load}"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "## D1 restore rehearsal"
    echo
    echo "Loaded \`$BACKUP_FOLDER\` into \`$TARGET\`: $size_bytes bytes, $total_tables tables, $total_rows rows."
    echo
    echo "| Step | Seconds |"; echo "|---|---|"
    echo "| Download | $t_download |"; echo "| Check and unpack | $t_check |"; echo "| Load | $t_load |"
    echo
    echo "| Table | Rows |"; echo "|---|---|"
    printf '%s\n' "$counts" | jq -r '"| `\(.t)` | \(.n) |"'
  } >> "$GITHUB_STEP_SUMMARY"
fi
