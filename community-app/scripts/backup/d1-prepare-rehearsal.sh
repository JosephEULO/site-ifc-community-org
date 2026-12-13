#!/usr/bin/env bash
# Prepare rehearsal (DEV-PROD-001 Phase 2): after restore-d1-rehearsal.yml has loaded the staging backup into
# ifc-community-rehearsal, run the two rehearsal SQL files on it, in this order:
#   1. community-app/cloudflare/data/rehearsal/neutralize-outboxes.sql   (every queued email, push, newsletter and guide
#      job marked as not going; copied sessions, hand-off codes and emailed codes cleared)
#   2. community-app/cloudflare/data/rehearsal/synthetic-testers.sql     (three @rehearsal.test testers)
# Run by .github/workflows/prepare-d1-rehearsal.yml. See docs/production/DEV-PROD-001-REHEARSAL.md.
#
# Safety, as in d1-restore-rehearsal.sh:
#   - The target is hard-coded below and is never read from the environment or an input.
#   - It refuses unless the target already holds the copy: user tables, including profiles, email_outbox, push_outbox,
#     newsletter_deliveries, guide_jobs and sessions (so it never runs on an empty or half-loaded database).
#   - Nothing printed contains SQL, row data, credentials or links: wrangler's output goes to files in a temporary folder
#     (mode 700, removed on exit) and only its lines without a link, a quote or an SQL keyword are shown. The report is
#     counts only: rows still waiting to go out (must be 0), sign-in rows left (must be 0), testers present (must be 3).
#
# Settings (environment):
#   CLOUDFLARE_ACCOUNT_ID    account that owns the database. Required.
#   CLOUDFLARE_API_TOKEN     token with D1 Edit on that account (wrangler reads it). Required.
#   WRANGLER                 wrangler command (default: wrangler on PATH). The workflow points it at 4.165.0.
#   SQL_DIR                  folder holding the two .sql files (default: the repo's cloudflare/data/rehearsal).
set -euo pipefail
umask 077

readonly TARGET=ifc-community-rehearsal
readonly REQUIRED_TABLES="profiles email_outbox push_outbox newsletter_deliveries newsletter_issues guide_jobs sessions auth_handoffs email_codes account_settings"

: "${CLOUDFLARE_ACCOUNT_ID:?Set CLOUDFLARE_ACCOUNT_ID}" "${CLOUDFLARE_API_TOKEN:?Set CLOUDFLARE_API_TOKEN}"
here="$(cd "$(dirname "$0")" && pwd)"
sql_dir="${SQL_DIR:-$here/../../cloudflare/data/rehearsal}"
neutralize="$sql_dir/neutralize-outboxes.sql"
testers="$sql_dir/synthetic-testers.sql"
[ -s "$neutralize" ] && [ -s "$testers" ] || { echo "::error::The rehearsal SQL files are missing" >&2; exit 2; }
read -r -a WRANGLER_CMD <<< "${WRANGLER:-wrangler}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

show_log() {
  sed -e 's/[[:cntrl:]]\[[0-9;]*[A-Za-z]//g' "$1" \
    | grep -v -i -E "https?://|signed|['\"\`]|\b(insert|values|create|update|delete|select|pragma)\b" \
    | cut -c1-200 || true
}
wr() {
  local name=$1; shift
  (cd "$work" && WRANGLER_SEND_METRICS=false "${WRANGLER_CMD[@]}" "$@" > "$work/$name.out" 2> "$work/$name.log" < /dev/null)
}
query() {
  if ! wr "$1" d1 execute "$TARGET" --remote --json --command "$2"; then
    show_log "$work/$1.log"; show_log "$work/$1.out"
    echo "::error::Could not query $TARGET" >&2
    return 1
  fi
  sed -n '/^\[/,$p' "$work/$1.out" | jq -c 'if (.[0].success == true) then .[0].results[] else error("query failed") end'
}
run_file() { # run_file <name> <file>
  if ! wr "$1" d1 execute "$TARGET" --remote --yes --file "$2"; then
    show_log "$work/$1.log"; show_log "$work/$1.out"
    echo "::error::Running $(basename "$2") on $TARGET failed" >&2
    exit 1
  fi
  show_log "$work/$1.out"
}
n_of() { query "$1" "$2" | jq -r '.n'; }

echo "1. Checking that $TARGET holds the loaded copy"
tables="$(query tables "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'" | jq -r '.name')" || exit 1
count=$(printf '%s\n' "$tables" | grep -c . || true)
[ "$count" -gt 0 ] || { echo "::error::$TARGET has no user tables: load the backup first (restore-d1-rehearsal.yml)" >&2; exit 1; }
missing=""
for t in $REQUIRED_TABLES; do printf '%s\n' "$tables" | grep -qx "$t" || missing+=" $t"; done
[ -z "$missing" ] || { echo "::error::$TARGET is missing tables:$missing. Refusing: the load looks incomplete" >&2; exit 1; }
echo "$TARGET has $count user tables"

echo "2. Neutralizing the outbound queues and copied sign-in material"
run_file neutralize "$neutralize"

echo "3. Adding the synthetic testers"
run_file testers "$testers"

echo "4. Checking the result (counts only)"
pending_sql="SELECT (SELECT COUNT(*) FROM email_outbox WHERE status NOT IN ('sent','cancelled','failed'))"
pending_sql+=" + (SELECT COUNT(*) FROM push_outbox WHERE status NOT IN ('sent','skipped','failed'))"
pending_sql+=" + (SELECT COUNT(*) FROM newsletter_deliveries WHERE status NOT IN ('sent','skipped','failed'))"
pending_sql+=" + (SELECT COUNT(*) FROM newsletter_issues WHERE status = 'sending')"
pending_sql+=" + (SELECT COUNT(*) FROM guide_jobs WHERE status IN ('queued','working')) AS n"
pending=$(n_of p1 "$pending_sql") || exit 1
signin=$(n_of p2 "SELECT (SELECT COUNT(*) FROM sessions) + (SELECT COUNT(*) FROM auth_handoffs) + (SELECT COUNT(*) FROM email_codes) AS n") || exit 1
testers_n=$(n_of p3 "SELECT COUNT(*) AS n FROM profiles WHERE email IN ('admin@rehearsal.test','member@rehearsal.test','talent@rehearsal.test')") || exit 1
echo "Waiting to go out: $pending"
echo "Sign-in rows left: $signin"
echo "Synthetic testers: $testers_n"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "## Prepared $TARGET"
    echo
    echo "| Check | Count | Expected |"; echo "|---|---|---|"
    echo "| Rows waiting to go out | $pending | 0 |"
    echo "| Sign-in rows (sessions, hand-offs, codes) | $signin | 0 |"
    echo "| Synthetic testers | $testers_n | 3 |"
  } >> "$GITHUB_STEP_SUMMARY"
fi
[ "$pending" = 0 ] && [ "$signin" = 0 ] && [ "$testers_n" = 3 ] || { echo "::error::$TARGET is not in the expected state" >&2; exit 1; }
echo "Done: $TARGET is ready for the rehearsal Workers."
