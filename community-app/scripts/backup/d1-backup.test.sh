#!/usr/bin/env bash
# shellcheck disable=SC2015 # "check && pass || fail" is safe here: pass only echoes, so it always succeeds.
# Tests d1-backup.sh offline: fake `wrangler` and `aws` commands stand in for Cloudflare, with a local folder as
# the bucket. Nothing leaves the machine and no real credentials are used.
# Run: bash community-app/scripts/backup/d1-backup.test.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
script="$here/d1-backup.sh"
t="$(mktemp -d)"
trap 'rm -rf "$t"' EXIT
fails=0
pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; fails=$((fails + 1)); }

mkdir -p "$t/bin" "$t/bucket"
# Fake wrangler: writes a small D1-style dump and prints a signed link the way wrangler 4.165.0 does.
cat > "$t/bin/wrangler" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG/wrangler.args"
out=""; while [ $# -gt 0 ]; do [ "$1" = "--output" ] && out="$2"; shift; done
[ "${FAKE_WRANGLER_FAIL:-0}" = 1 ] && { echo "✘ Authentication error [code: 10000]"; exit 1; }
echo "🌀 Executing on remote database ifc-community-staging (a583391c):"
echo "You can also download your export from the following URL manually. This link will be valid for one hour: https://example.invalid/signed?X-Amz-Signature=SECRETSIG"
printf 'PRAGMA defer_foreign_keys=TRUE;\nCREATE TABLE members(id TEXT);\nINSERT INTO members VALUES(%s);\n' "'ROWDATA-SENTINEL'" > "$out"
echo "🌀 Downloaded to $out successfully!"
EOF
# Fake aws: maps s3://bucket/key to $FAKE_BUCKET/key. Strict like the real CLI (OPS-010): an option the command does
# not know is a ParamValidation error, exit 252. As with the real CLI, cp and rm accept --only-show-errors and
# `s3 ls` does not. FAKE_AWS_REJECT lists options to refuse as well, as a newer CLI might.
# Failure switches: FAKE_AWS_FAIL_UPLOAD=1 (cp into R2 fails), FAKE_AWS_DROP=<file> (cp into R2 of that file "succeeds"
# but stores nothing), FAKE_AWS_FAIL_LS=1 (every listing fails with an error that names the endpoint).
cat > "$t/bin/aws" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG/aws.args"
[ "${1:-}" = --version ] && { echo "aws-cli/2.99.0-fake Python/3.13 Linux/6 exe/x86_64"; exit 0; }
svc="$1"; shift
pos=() opts=() bucket="" key=""
while [ $# -gt 0 ]; do
  case "$1" in
    --endpoint-url|--bucket|--key|--query|--output) opts+=("$1"); [ "$1" = --bucket ] && bucket="$2"; [ "$1" = --key ] && key="$2"; shift 2 ;;
    --*) opts+=("$1"); shift ;;
    *) pos+=("$1"); shift ;;
  esac
done
sub="${pos[0]:-}"
case "$svc $sub" in
  "s3 cp") allowed=" --endpoint-url --only-show-errors " ;;
  "s3 ls") allowed=" --endpoint-url " ;;
  "s3 rm") allowed=" --endpoint-url --only-show-errors --recursive " ;;
  "s3api head-object") allowed=" --endpoint-url --bucket --key --query --output " ;;
  *) echo "aws: [ERROR]: argument operation: Invalid choice: $svc $sub" >&2; exit 252 ;;
esac
for o in "${opts[@]}"; do
  if [[ "$allowed" != *" $o "* ]] || [[ " ${FAKE_AWS_REJECT:-} " == *" $o "* ]]; then
    echo "" >&2; echo "aws: [ERROR]: An error occurred (ParamValidation): Unknown options: $o" >&2; exit 252
  fi
done
loc() { local p="${1#s3://}"; echo "$FAKE_BUCKET/${p#*/}"; }
case "$svc $sub" in
  "s3 cp") src="${pos[1]}"; dst="${pos[2]}"
      if [[ "$dst" == s3://* ]]; then
        [ "${FAKE_AWS_FAIL_UPLOAD:-0}" = 1 ] && { echo "upload failed: $src to $dst An error occurred (AccessDenied) when calling the PutObject operation: Access Denied" >&2; exit 1; }
        [ -n "${FAKE_AWS_DROP:-}" ] && [ "$(basename "$dst")" = "$FAKE_AWS_DROP" ] && { echo "upload: $src to $dst"; exit 0; }
        dst="$(loc "$dst")"; mkdir -p "$(dirname "$dst")"
      fi
      [[ "$src" == s3://* ]] && { src="$(loc "$src")"; [ -f "$src" ] || { echo "fatal error: An error occurred (404) when calling the HeadObject operation: Key not found" >&2; exit 1; }; }
      cp "$src" "$dst"; echo "upload: done" ;;
  "s3 ls") [ "${FAKE_AWS_FAIL_LS:-0}" = 1 ] && { echo "Could not connect to the endpoint URL: \"https://acct.r2.cloudflarestorage.com/ifc-db-backups?list-type=2\"" >&2; exit 255; }
      d="$(loc "${pos[1]}")"; [ -d "$d" ] || exit 1
      for e in "$d"/*/; do [ -d "$e" ] && echo "                           PRE $(basename "$e")/"; done
      for e in "$d"/*; do [ -f "$e" ] && echo "2026-12-13 07:40:00 $(stat -c %s "$e") $(basename "$e")"; done; true ;;
  "s3 rm") rm -rf "$(loc "${pos[1]}")" ;;
  "s3api head-object") f="$FAKE_BUCKET/$key"
      [ -f "$f" ] || { echo "" >&2; echo "An error occurred (404) when calling the HeadObject operation: Not Found" >&2; exit 254; }
      stat -c %s "$f" ;;
esac
EOF
chmod +x "$t/bin/wrangler" "$t/bin/aws"

run() { # run <name> [VAR=value...]: runs the script, output to $t/<name>.out, exit code to $t/<name>.rc
  local n="$1"; shift
  mkdir -p "$t/log-$n"
  set +e
  env -i PATH="$t/bin:/usr/bin:/bin" HOME="$t" FAKE_LOG="$t/log-$n" FAKE_BUCKET="$t/bucket" \
    CLOUDFLARE_ACCOUNT_ID=acct CLOUDFLARE_API_TOKEN=TOKEN-SENTINEL R2_ACCESS_KEY_ID=KEYID-SENTINEL \
    R2_SECRET_ACCESS_KEY=SECRET-SENTINEL "$@" bash "$script" > "$t/$n.out" 2>&1
  echo $? > "$t/$n.rc"
  set -e
}
no_leaks() { ! grep -q -E 'ROWDATA-SENTINEL|SECRETSIG|TOKEN-SENTINEL|KEYID-SENTINEL|SECRET-SENTINEL|https?://' "$t/$1.out"; }

# Old and recent copies, plus things that must never be touched.
old="$(date -u -d '-20 days' +%Y-%m-%d)"; recent="$(date -u -d '-3 days' +%Y-%m-%d)"
mkdir -p "$t/bucket/d1-staging/ifc-community-staging-${old}T0737Z" "$t/bucket/d1-staging/ifc-community-staging-${recent}T0737Z" \
  "$t/bucket/d1-staging/notes-${old}T0737Z" "$t/bucket/staging/ifc-${old}T0700Z" "$t/bucket/dev/ifc-${old}T0700Z"
touch "$t/bucket/d1-staging/ifc-community-staging-${old}T0737Z/x" "$t/bucket/staging/ifc-${old}T0700Z/x"

# 1. Dry run: exports and checks, uploads and deletes nothing.
run dry DRY_RUN=1
[ "$(cat "$t/dry.rc")" = 0 ] && pass "dry run succeeds" || { fail "dry run succeeds"; cat "$t/dry.out"; }
grep -q "DRY RUN" "$t/dry.out" && pass "dry run says what it would do" || fail "dry run says what it would do"
[ ! -e "$t/log-dry/aws.args" ] && pass "dry run never calls aws" || fail "dry run never calls aws"
no_leaks dry && pass "dry run prints no data, secrets or links" || fail "dry run prints no data, secrets or links"

# 2. Real run against the fake bucket.
run real
[ "$(cat "$t/real.rc")" = 0 ] && pass "backup succeeds" || { fail "backup succeeds"; cat "$t/real.out"; }
new="$(ls -d "$t"/bucket/d1-staging/ifc-community-staging-"$(date -u +%Y-%m-%d)"T*Z 2>/dev/null | head -1 || true)"
[ -n "$new" ] && (cd "$new" && sha256sum -c SHA256SUMS --quiet) && pass "upload has a valid checksum" || fail "upload has a valid checksum"
[ -n "$new" ] && gzip -t "$new/ifc-community-staging.sql.gz" && pass "upload is gzip" || fail "upload is gzip"
[ ! -e "$t/bucket/d1-staging/ifc-community-staging-${old}T0737Z" ] && pass "old copy pruned" || fail "old copy pruned"
[ -e "$t/bucket/d1-staging/ifc-community-staging-${recent}T0737Z" ] && pass "recent copy kept" || fail "recent copy kept"
[ -e "$t/bucket/d1-staging/notes-${old}T0737Z" ] && pass "unrelated folder in d1-staging kept" || fail "unrelated folder in d1-staging kept"
[ -e "$t/bucket/staging/ifc-${old}T0700Z/x" ] && [ -e "$t/bucket/dev/ifc-${old}T0700Z" ] && pass "other prefixes untouched" || fail "other prefixes untouched"
grep -q -- "d1 export ifc-community-staging --remote --output" "$t/log-real/wrangler.args" && pass "wrangler runs d1 export --remote" || fail "wrangler runs d1 export --remote"
! grep -q -E 'execute|migrations' "$t/log-real/wrangler.args" && pass "wrangler never runs execute or migrations" || fail "wrangler never runs execute or migrations"
! grep -E '^s3 rm' "$t/log-real/aws.args" | grep -v -q "s3://ifc-db-backups/d1-staging/ifc-community-staging-" && pass "deletes stay under d1-staging/" || fail "deletes stay under d1-staging/"
no_leaks real && pass "backup prints no data, secrets or links" || fail "backup prints no data, secrets or links"

# 3. Failures stop the run and still print nothing secret.
run wfail FAKE_WRANGLER_FAIL=1 FORCE=1
[ "$(cat "$t/wfail.rc")" != 0 ] && pass "export failure fails the run" || fail "export failure fails the run"
no_leaks wfail && pass "failure output has no secrets" || fail "failure output has no secrets"
run nocreds CLOUDFLARE_API_TOKEN=
[ "$(cat "$t/nocreds.rc")" != 0 ] && pass "missing token fails the run" || fail "missing token fails the run"
run badprefix R2_PREFIX=../staging
[ "$(cat "$t/badprefix.rc")" = 2 ] && pass "unsafe prefix refused" || fail "unsafe prefix refused"

# 4. Only the allowlisted databases, each in its own folder.
run baddb D1_DATABASE=ifc-community-rehearsal
[ "$(cat "$t/baddb.rc")" = 2 ] && [ ! -e "$t/log-baddb/wrangler.args" ] && pass "a database outside the allowlist is refused" || fail "a database outside the allowlist is refused"
run crossprefix D1_DATABASE=ifc-community-prod R2_PREFIX=d1-staging
[ "$(cat "$t/crossprefix.rc")" = 2 ] && [ ! -e "$t/log-crossprefix/wrangler.args" ] && pass "production can't use staging's folder" || fail "production can't use staging's folder"
run crossprefix2 R2_PREFIX=d1-prod
[ "$(cat "$t/crossprefix2.rc")" = 2 ] && pass "staging can't use production's folder" || fail "staging can't use production's folder"
oldp="$t/bucket/d1-prod/ifc-community-prod-${old}T0737Z"; recentp="$t/bucket/d1-prod/ifc-community-prod-${recent}T0737Z"
mkdir -p "$oldp" "$recentp"; touch "$oldp/x"
stag_before="$(find "$t/bucket/d1-staging" -mindepth 1 -maxdepth 1 | sort)"
run prod D1_DATABASE=ifc-community-prod
newp="$(ls -d "$t"/bucket/d1-prod/ifc-community-prod-"$(date -u +%Y-%m-%d)"T*Z 2>/dev/null | head -1 || true)"
[ "$(cat "$t/prod.rc")" = 0 ] && [ -n "$newp" ] && (cd "$newp" && sha256sum -c SHA256SUMS --quiet) && pass "production backup lands in d1-prod/ with a valid checksum" || { fail "production backup lands in d1-prod/ with a valid checksum"; cat "$t/prod.out"; }
[ ! -e "$oldp" ] && [ -e "$recentp" ] && pass "production pruning keeps 14 days in d1-prod/" || fail "production pruning keeps 14 days in d1-prod/"
[ "$(find "$t/bucket/d1-staging" -mindepth 1 -maxdepth 1 | sort)" = "$stag_before" ] && pass "a production run leaves d1-staging/ untouched" || fail "a production run leaves d1-staging/ untouched"
grep -q -- "d1 export ifc-community-prod --remote --output" "$t/log-prod/wrangler.args" && pass "wrangler exports ifc-community-prod" || fail "wrangler exports ifc-community-prod"
no_leaks prod && pass "production run prints no data, secrets or links" || fail "production run prints no data, secrets or links"

# 5. Safe to run twice a day: a second run finds today's complete copy and stops before exporting.
today_dirs() { find "$t/bucket/$1" -mindepth 1 -maxdepth 1 -name "*-$(date -u +%Y-%m-%d)T*Z" | wc -l; }
before_s=$(today_dirs d1-staging)
run again
[ "$(cat "$t/again.rc")" = 0 ] && grep -q "^Today's copy of ifc-community-staging is already in R2" "$t/again.out" && [ ! -e "$t/log-again/wrangler.args" ] \
  && [ "$(today_dirs d1-staging)" = "$before_s" ] && pass "a second run the same day skips before exporting" || { fail "a second run the same day skips before exporting"; cat "$t/again.out"; }
! grep -q -E ' (cp|rm) ' "$t/log-again/aws.args" && pass "the skipped run only lists R2" || fail "the skipped run only lists R2"
run againprod D1_DATABASE=ifc-community-prod
[ "$(cat "$t/againprod.rc")" = 0 ] && [ ! -e "$t/log-againprod/wrangler.args" ] && pass "production is not exported twice in a day" || fail "production is not exported twice in a day"
run forced FORCE=1
[ "$(cat "$t/forced.rc")" = 0 ] && grep -q -- "d1 export ifc-community-staging" "$t/log-forced/wrangler.args" && pass "FORCE=1 takes another copy" || { fail "FORCE=1 takes another copy"; cat "$t/forced.out"; }
for d in "$t"/bucket/d1-prod/ifc-community-prod-"$(date -u +%Y-%m-%d)"T*Z; do rm -f "$d/SHA256SUMS"; done
run partialprod D1_DATABASE=ifc-community-prod
[ "$(cat "$t/partialprod.rc")" = 0 ] && grep -q -- "d1 export ifc-community-prod" "$t/log-partialprod/wrangler.args" && pass "an incomplete copy of today does not count" || { fail "an incomplete copy of today does not count"; cat "$t/partialprod.out"; }
no_leaks again && no_leaks forced && pass "skip and forced runs print no data, secrets or links" || fail "skip and forced runs print no data, secrets or links"

# 6. OPS-010: every aws or wrangler failure fails the run, and "Done: saved" only follows a verified copy.
grep -q '^aws CLI: aws-cli/' "$t/real.out" && pass "the aws CLI version is printed" || fail "the aws CLI version is printed"
! grep -q -- '--only-show-errors' "$t/log-real/aws.args" && pass "no aws command gets --only-show-errors" || fail "no aws command gets --only-show-errors"
grep -q '^s3api .*head-object .*--key d1-staging/ifc-community-staging-.*/SHA256SUMS' "$t/log-real/aws.args" \
  && grep -q '^s3api .*head-object .*--key d1-staging/ifc-community-staging-.*/ifc-community-staging.sql.gz' "$t/log-real/aws.args" \
  && grep -q '^Verified in R2: ' "$t/real.out" && pass "both objects are checked with head-object" || fail "both objects are checked with head-object"
notdone() { [ "$(cat "$t/$1.rc")" != 0 ] && ! grep -q 'Done: saved' "$t/$1.out"; }
run newcli FORCE=1 FAKE_AWS_REJECT=--only-show-errors
[ "$(cat "$t/newcli.rc")" = 0 ] && grep -q 'Done: saved' "$t/newcli.out" && pass "works with an aws CLI that rejects --only-show-errors everywhere" || { fail "works with an aws CLI that rejects --only-show-errors everywhere"; cat "$t/newcli.out"; }
run rejectls FAKE_AWS_REJECT=--endpoint-url
notdone rejectls && grep -q 'Unknown options: --endpoint-url' "$t/rejectls.out" && [ ! -e "$t/log-rejectls/wrangler.args" ] \
  && pass "an option aws rejects fails the run before exporting" || { fail "an option aws rejects fails the run before exporting"; cat "$t/rejectls.out"; }
run rejectcp FORCE=1 FAKE_AWS_REJECT=--endpoint-url
notdone rejectcp && grep -q 'Unknown options' "$t/rejectcp.out" && pass "an option aws rejects on upload fails the run, no Done" || { fail "an option aws rejects on upload fails the run, no Done"; cat "$t/rejectcp.out"; }
run upfail FORCE=1 FAKE_AWS_FAIL_UPLOAD=1
notdone upfail && grep -q '::error::Copy .* failed' "$t/upfail.out" && ! grep -q -E '^(4|5)\. ' "$t/upfail.out" \
  && pass "a failed upload fails the run and never prints Done" || { fail "a failed upload fails the run and never prints Done"; cat "$t/upfail.out"; }
for f in SHA256SUMS ifc-community-staging.sql.gz; do
  mkdir -p "$t/drop-$f"  # own bucket: an earlier run in the same minute would have left a folder with the same name
  run "drop-$f" FORCE=1 FAKE_AWS_DROP="$f" FAKE_BUCKET="$t/drop-$f"
  notdone "drop-$f" && grep -q "::error::d1-staging/ifc-community-staging-.*/$f is missing from R2 after the upload" "$t/drop-$f.out" \
    && ! grep -q -E '^ s3 rm|^s3 rm' "$t/log-drop-$f/aws.args" \
    && pass "verification catches a missing $f (upload said ok, nothing stored)" || { fail "verification catches a missing $f"; cat "$t/drop-$f.out"; }
done
run lsfail FAKE_AWS_FAIL_LS=1
notdone lsfail && [ ! -e "$t/log-lsfail/wrangler.args" ] && grep -q '::error::Listing .* failed' "$t/lsfail.out" \
  && pass "a failed listing stops the run before exporting" || { fail "a failed listing stops the run before exporting"; cat "$t/lsfail.out"; }
run prunefail FORCE=1 FAKE_AWS_FAIL_LS=1
notdone prunefail && grep -q '^Verified in R2' "$t/prunefail.out" && grep -q '::error::Listing .* failed' "$t/prunefail.out" \
  && pass "a failed prune listing fails the run (was ignored before)" || { fail "a failed prune listing fails the run"; cat "$t/prunefail.out"; }
no_leaks lsfail && no_leaks prunefail && no_leaks upfail && pass "aws errors are shown without the endpoint or secrets" || fail "aws errors are shown without the endpoint or secrets"
mkdir -p "$t/empty"
run firstrun D1_DATABASE=ifc-community-prod FAKE_BUCKET="$t/empty"
[ "$(cat "$t/firstrun.rc")" = 0 ] && grep -q 'Done: saved d1-prod/' "$t/firstrun.out" && pass "a first run into an empty folder succeeds (empty listing is not an error)" || { fail "a first run into an empty folder succeeds"; cat "$t/firstrun.out"; }

echo
[ "$fails" = 0 ] && echo "All d1-backup tests passed" || { echo "$fails d1-backup test(s) failed"; exit 1; }
