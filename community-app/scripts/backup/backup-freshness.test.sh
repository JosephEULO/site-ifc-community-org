#!/usr/bin/env bash
# shellcheck disable=SC2015 # "check && pass || fail" is safe here: pass only echoes, so it always succeeds.
# Tests backup-freshness.sh offline: a fake `aws` reads a local folder as the R2 bucket. No credentials, no network.
# Run: bash community-app/scripts/backup/backup-freshness.test.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
script="$here/backup-freshness.sh"
t="$(mktemp -d)"
trap 'rm -rf "$t"' EXIT
fails=0
pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; fails=$((fails + 1)); }

mkdir -p "$t/bin"
cat > "$t/bin/aws" <<'AWS'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG"
# Strict like the real CLI (OPS-010): `s3 ls` takes only --endpoint-url; anything else (--only-show-errors included) is
# a ParamValidation error, exit 252. FAKE_AWS_FAIL_LS=1 makes every listing fail with an error that names the endpoint.
args=(); for a in "$@"; do case "$a" in --endpoint-url) ;; https://*) ;;
  --*) echo "" >&2; echo "aws: [ERROR]: An error occurred (ParamValidation): Unknown options: $a" >&2; exit 252 ;;
  *) args+=("$a");; esac; done
[ "${args[1]}" = ls ] || exit 9
[ "${FAKE_AWS_FAIL_LS:-0}" = 1 ] && { echo "Could not connect to the endpoint URL: \"https://acct.r2.cloudflarestorage.com/ifc-db-backups\"" >&2; exit 255; }
p="${args[2]#s3://}"; d="$FAKE_BUCKET/${p#*/}"; [ -d "$d" ] || exit 1
for e in "$d"/*; do
  [ -e "$e" ] || continue
  if [ -d "$e" ]; then echo "                           PRE $(basename "$e")/"; else echo "2026-12-13 07:40:00        123 $(basename "$e")"; fi
done
AWS
chmod +x "$t/bin/aws"

NOW=$(date -u -d '2026-12-13 12:00:00' +%s)
copy() { # copy <prefix> <db> <stamp> [files...]
  local d="$t/bucket/$1/$2-$3"; mkdir -p "$d"; shift 3
  for f in "$@"; do touch "$d/$f"; done
}
run() { # run <name> [VAR=value...]
  local n="$1"; shift
  set +e
  env -i PATH="$t/bin:/usr/local/bin:/usr/bin:/bin" FAKE_LOG="$t/$n.aws" FAKE_BUCKET="$t/bucket" NOW_EPOCH="$NOW" \
    CLOUDFLARE_ACCOUNT_ID=acct R2_ACCESS_KEY_ID=KEYID-SENTINEL R2_SECRET_ACCESS_KEY=SECRET-SENTINEL \
    REPORT_FILE="$t/$n.report" "$@" bash "$script" > "$t/$n.out" 2>&1
  echo $? > "$t/$n.rc"
  set -e
}
no_leaks() { ! grep -q -E 'KEYID-SENTINEL|SECRET-SENTINEL|https?://' "$t/$1.out"; }

# 1. Both fresh (prod 4h, staging 4h old), with older copies and an unrelated folder around.
copy d1-prod ifc-community-prod 2026-12-13T0737Z ifc-community-prod.sql.gz SHA256SUMS
copy d1-prod ifc-community-prod 2026-12-12T0737Z ifc-community-prod.sql.gz SHA256SUMS
copy d1-staging ifc-community-staging 2026-12-13T0739Z ifc-community-staging.sql.gz SHA256SUMS
copy d1-staging notes 2026-12-13T1100Z x
run fresh
[ "$(cat "$t/fresh.rc")" = 0 ] && pass "fresh backups pass" || { fail "fresh backups pass"; cat "$t/fresh.out"; }
grep -q -x 'ifc-community-prod: ok, newest copy is 4h old, 2 copies in d1-prod/' "$t/fresh.out" && pass "reports production age and copies" || { fail "reports production age and copies"; cat "$t/fresh.out"; }
grep -q -x 'ifc-community-staging: ok, newest copy is 4h old, 1 copies in d1-staging/' "$t/fresh.out" && pass "ignores folders that are not backups" || fail "ignores folders that are not backups"
cmp -s "$t/fresh.out" "$t/fresh.report" && pass "writes the same lines to REPORT_FILE" || fail "writes the same lines to REPORT_FILE"
! grep -q -E ' (cp|rm) ' "$t/fresh.aws" && pass "only lists, never copies or deletes" || fail "only lists, never copies or deletes"
no_leaks fresh && pass "prints no secrets or links" || fail "prints no secrets or links"

# 2. 27 hours later the same copies are stale (limit 26h).
NOW=$(date -u -d '2026-12-14 10:40:00' +%s)
run stale
[ "$(cat "$t/stale.rc")" = 1 ] && grep -q -x 'ifc-community-prod: STALE, newest copy is 27h old (limit 26h), 2 copies in d1-prod/' "$t/stale.out" \
  && pass "a copy older than 26h is stale" || { fail "a copy older than 26h is stale"; cat "$t/stale.out"; }
run limit MAX_AGE_HOURS=30
[ "$(cat "$t/limit.rc")" = 0 ] && pass "MAX_AGE_HOURS moves the limit" || fail "MAX_AGE_HOURS moves the limit"
NOW=$(date -u -d '2026-12-13 12:00:00' +%s)

# 3. A newest copy missing its checksum file is incomplete.
copy d1-prod ifc-community-prod 2026-12-13T0900Z ifc-community-prod.sql.gz
run partial
[ "$(cat "$t/partial.rc")" = 1 ] && grep -q '^ifc-community-prod: INCOMPLETE, newest copy (3h old) holds 1 of 2 files' "$t/partial.out" \
  && pass "a newest copy without SHA256SUMS is incomplete" || { fail "a newest copy without SHA256SUMS is incomplete"; cat "$t/partial.out"; }
rm -rf "$t/bucket/d1-prod/ifc-community-prod-2026-12-13T0900Z"

# 4. No production folder at all.
rm -rf "$t/bucket/d1-prod"
run missing
[ "$(cat "$t/missing.rc")" = 1 ] && grep -q -x 'ifc-community-prod: STALE, no copy found in d1-prod/' "$t/missing.out" \
  && grep -q '^ifc-community-staging: ok' "$t/missing.out" && pass "a missing database is stale, the other still reported" || { fail "a missing database is stale, the other still reported"; cat "$t/missing.out"; }
run nocreds R2_ACCESS_KEY_ID=
[ "$(cat "$t/nocreds.rc")" != 0 ] && pass "missing credentials fail" || fail "missing credentials fail"

# 4b. OPS-010: a listing that fails is an ERROR, not "no copy found", and no aws command gets --only-show-errors.
! grep -q -- '--only-show-errors' "$t/fresh.aws" && pass "no aws command gets --only-show-errors" || fail "no aws command gets --only-show-errors"
run lsfail FAKE_AWS_FAIL_LS=1
[ "$(cat "$t/lsfail.rc")" = 1 ] && grep -q -x 'ifc-community-prod: ERROR, could not list d1-prod/ in R2 (aws exit 255)' "$t/lsfail.report" \
  && grep -q -x 'ifc-community-staging: ERROR, could not list d1-staging/ in R2 (aws exit 255)' "$t/lsfail.report" \
  && ! grep -q 'no copy found' "$t/lsfail.out" && pass "a listing error is reported as ERROR, not as no copy found" || { fail "a listing error is reported as ERROR, not as no copy found"; cat "$t/lsfail.out"; }
no_leaks lsfail && pass "a listing error is shown without the endpoint" || { fail "a listing error is shown without the endpoint"; cat "$t/lsfail.out"; }

# 5. The alert: a fake `gh` keeps issues in a JSON file.
alert="$here/backup-freshness-alert.sh"
cat > "$t/bin/gh" <<'GH'
#!/usr/bin/env bash
exec python3 - "$FAKE_ISSUES" "$@" <<'PY'
import json, sys, subprocess
db, args = sys.argv[1], sys.argv[2:]
issues = json.load(open(db))
method, path, fields, jq = "GET", None, {}, None
i = 1
while i < len(args):
    a = args[i]
    if a == "-X": method = args[i + 1]; i += 2; continue
    if a == "-f": k, v = args[i + 1].split("=", 1); fields[k] = v; i += 2; continue
    if a == "--jq": jq = args[i + 1]; i += 2; continue
    path = a; i += 1
if fields and method == "GET": method = "POST"
parts = path.split("?")[0].split("/")
if parts[-1] == "issues" and method == "GET":
    out = [x for x in issues if x["state"] == "open"]
elif parts[-1] == "issues" and method == "POST":
    out = {"number": len(issues) + 1, "title": fields["title"], "state": "open", "comments": [fields["body"]]}; issues.append(out)
elif parts[-1] == "comments":
    n = int(parts[-2]); [x for x in issues if x["number"] == n][0]["comments"].append(fields["body"]); out = {}
else:
    n = int(parts[-1]); x = [x for x in issues if x["number"] == n][0]; x["state"] = fields.get("state", x["state"]); out = x
json.dump(issues, open(db, "w"))
s = json.dumps(out)
print(subprocess.run(["jq", "-r", jq], input=s, capture_output=True, text=True).stdout.rstrip("\n") if jq else s)
PY
GH
chmod +x "$t/bin/gh"
echo '[]' > "$t/issues.json"
arun() { env -i PATH="$t/bin:/usr/local/bin:/usr/bin:/bin" FAKE_ISSUES="$t/issues.json" GH_REPO=o/r RUN_URL=run-1 "$@" bash "$alert"; }
iq() { jq -r "$1" "$t/issues.json"; }
[ "$(arun STATUS=ok REPORT_FILE="$t/fresh.report")" = "Nothing to do" ] && [ "$(iq length)" = 0 ] && pass "fresh with no issue: nothing to do" || fail "fresh with no issue: nothing to do"
[ "$(arun STATUS=stale REPORT_FILE="$t/stale.report")" = "Opened #1" ] && [ "$(iq '.[0].title')" = "Nightly D1 backup is stale" ] \
  && iq '.[0].comments[0]' | grep -q 'STALE, newest copy is 27h old' && pass "stale opens one issue with the report" || fail "stale opens one issue with the report"
[ "$(arun STATUS=stale REPORT_FILE="$t/stale.report")" = "Commented on #1" ] && [ "$(iq length)" = 1 ] && [ "$(iq '.[0].comments | length')" = 2 ] \
  && pass "still stale comments on the same issue (no duplicates)" || fail "still stale comments on the same issue (no duplicates)"
[ "$(arun STATUS=ok REPORT_FILE="$t/fresh.report")" = "Closed #1" ] && [ "$(iq '.[0].state')" = closed ] && pass "fresh again closes the issue" || fail "fresh again closes the issue"
! grep -q -E 'KEYID-SENTINEL|SECRET-SENTINEL' "$t/issues.json" && pass "the issue text holds no secrets" || fail "the issue text holds no secrets"
arun STATUS=maybe REPORT_FILE="$t/fresh.report" > /dev/null 2>&1 && fail "an unknown STATUS is refused" || pass "an unknown STATUS is refused"

echo
[ "$fails" = 0 ] && echo "All backup-freshness tests passed" || { echo "$fails backup-freshness test(s) failed"; exit 1; }
