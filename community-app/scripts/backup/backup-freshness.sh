#!/usr/bin/env bash
# Checks that the nightly D1 backups are fresh (DEV-OPS-006). Run by .github/workflows/backup-freshness.yml.
#
# For each database it lists the dated folders in the R2 bucket (d1-prod/ifc-community-prod-YYYY-MM-DDTHHMMZ/,
# d1-staging/ifc-community-staging-...), takes the newest, and checks that it is at most MAX_AGE_HOURS old and holds
# both files a backup writes (<db>.sql.gz and SHA256SUMS). It reads R2 itself rather than GitHub's run history, so a
# run that "succeeded" without leaving a copy is caught too. It only lists: nothing is downloaded or deleted.
#
# Prints one line per database (age in hours, number of copies) and writes the same lines to $REPORT_FILE if set.
# Exits 1 if any database is stale or missing, or its folder can't be listed (an ERROR line), 0 otherwise. Nothing printed holds data, credentials or links.
#
# Settings (environment):
#   CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY   R2 token with read access to the bucket. Required.
#   R2_BUCKET        default ifc-db-backups
#   MAX_AGE_HOURS    default 26
#   NOW_EPOCH        the time to judge against, in seconds (default: now; for tests)
#   REPORT_FILE      optional file to write the report lines to
set -euo pipefail

: "${CLOUDFLARE_ACCOUNT_ID:?Set CLOUDFLARE_ACCOUNT_ID}" "${R2_ACCESS_KEY_ID:?Set R2_ACCESS_KEY_ID}" "${R2_SECRET_ACCESS_KEY:?Set R2_SECRET_ACCESS_KEY}"
BUCKET="${R2_BUCKET:-ifc-db-backups}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-26}"
NOW_EPOCH="${NOW_EPOCH:-$(date -u +%s)}"
[[ "$MAX_AGE_HOURS" =~ ^[1-9][0-9]*$ ]] || { echo "MAX_AGE_HOURS must be a whole number of hours" >&2; exit 2; }
[[ "$NOW_EPOCH" =~ ^[0-9]+$ ]] || { echo "NOW_EPOCH must be seconds" >&2; exit 2; }

export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION=auto
# No --only-show-errors: `aws s3 ls` rejects it, and with it every listing here failed and was read as "no copy found"
# (OPS-010). A listing that fails is now reported as an ERROR line, never as an empty folder.
s3=(aws s3 --endpoint-url "https://$CLOUDFLARE_ACCOUNT_ID.r2.cloudflarestorage.com")
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# Lists an R2 path into $work/ls.out. `aws s3 ls` exits 1 with no output and no error when nothing is there: an empty
# listing (returns 0). Any other failure prints the error without the endpoint and returns 1.
s3_ls() {
  local rc=0
  "${s3[@]}" ls "$1" > "$work/ls.out" 2> "$work/ls.err" || rc=$?
  if [ "$rc" -ne 0 ] && ! { [ "$rc" -eq 1 ] && [ ! -s "$work/ls.out" ] && [ ! -s "$work/ls.err" ]; }; then
    sed -E -e 's#https?://[^[:space:]"]*#<url>#g' "$work/ls.err" >&2 || true
    ls_rc=$rc
    return 1
  fi
}

stale=0 ls_rc=0
report=()
for pair in ifc-community-prod:d1-prod ifc-community-staging:d1-staging; do
  db=${pair%%:*} prefix=${pair#*:}
  pattern="^$db-([0-9]{4}-[0-9]{2}-[0-9]{2})T([0-9]{2})([0-9]{2})Z/\$"
  copies=0 newest=""
  if ! s3_ls "s3://$BUCKET/$prefix/"; then
    report+=("$db: ERROR, could not list $prefix/ in R2 (aws exit $ls_rc)")
    stale=$((stale + 1))
    continue
  fi
  while read -r dir; do
    if [[ "$dir" =~ $pattern ]]; then
      copies=$((copies + 1))
      [[ "$dir" > "$newest" ]] && newest="$dir"
    fi
  done < <(awk '$1 == "PRE" { print $2 }' "$work/ls.out")
  if [ -z "$newest" ]; then
    report+=("$db: STALE, no copy found in $prefix/")
    stale=$((stale + 1))
    continue
  fi
  [[ "$newest" =~ $pattern ]]
  taken=$(date -u -d "${BASH_REMATCH[1]} ${BASH_REMATCH[2]}:${BASH_REMATCH[3]}:00" +%s)
  age=$(( (NOW_EPOCH - taken) / 3600 ))
  if ! s3_ls "s3://$BUCKET/$prefix/$newest"; then
    report+=("$db: ERROR, could not list $prefix/$newest in R2 (aws exit $ls_rc)")
    stale=$((stale + 1))
    continue
  fi
  files=$(awk '{ print $NF }' "$work/ls.out" | grep -c -x -E "$db\.sql\.gz|SHA256SUMS" || true)
  if [ "$age" -gt "$MAX_AGE_HOURS" ]; then
    report+=("$db: STALE, newest copy is ${age}h old (limit ${MAX_AGE_HOURS}h), $copies copies in $prefix/")
    stale=$((stale + 1))
  elif [ "$files" != 2 ]; then
    report+=("$db: INCOMPLETE, newest copy (${age}h old) holds $files of 2 files, $copies copies in $prefix/")
    stale=$((stale + 1))
  else
    report+=("$db: ok, newest copy is ${age}h old, $copies copies in $prefix/")
  fi
done

printf '%s\n' "${report[@]}"
[ -z "${REPORT_FILE:-}" ] || printf '%s\n' "${report[@]}" > "$REPORT_FILE"
[ "$stale" -eq 0 ]
