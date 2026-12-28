#!/usr/bin/env bash
# shellcheck disable=SC2015 # "check && pass || fail" is safe here: pass only echoes, so it always succeeds.
# Tests d1-prepare-rehearsal.sh offline: a fake `wrangler` keeps the target database in a local SQLite file (through
# Python's sqlite3) and answers --json the way wrangler 4.165.0 does. The "loaded copy" is built from the data Worker's
# real migrations plus synthetic rows. Nothing leaves the machine and no real credentials are used.
# Run: bash community-app/scripts/backup/d1-prepare-rehearsal.test.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
script="$here/d1-prepare-rehearsal.sh"
migrations="$here/../../cloudflare/data/migrations"
t="$(mktemp -d)"
trap 'rm -rf "$t"' EXIT
fails=0
pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; fails=$((fails + 1)); }

mkdir -p "$t/bin"
cat > "$t/bin/wrangler" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG/wrangler.args"
[ "${FAKE_WRANGLER_FAIL:-0}" = 1 ] && [[ " $* " == *" --file "* ]] && { echo "✘ near \"UPDATE\": error in UPDATE email_outbox SET data='ROWDATA-SENTINEL' [code: 7500]" >&2; exit 1; }
exec python3 - "$FAKE_DB" "$@" <<'PY'
import json, sqlite3, sys
db, args = sys.argv[1], sys.argv[2:]
con = sqlite3.connect(db); con.row_factory = sqlite3.Row
if "--file" in args:
    con.executescript(open(args[args.index("--file") + 1]).read()); con.commit()
    print("🌀 Executing on remote database ifc-community-rehearsal (fake):"); print("🚣 Executed commands successfully.")
else:
    rows = [dict(r) for r in con.execute(args[args.index("--command") + 1])]
    print(json.dumps([{"results": rows, "success": True, "meta": {"duration": 0}}], indent=2))
PY
EOF
chmod +x "$t/bin/wrangler"

# The loaded copy: every migration, then synthetic rows waiting to go out, sent history and copied sign-in rows.
loaded_db() {
  rm -f "$t/db.sqlite"
  python3 - "$t/db.sqlite" "$migrations" <<'PY'
import glob, os, sqlite3, sys
con = sqlite3.connect(sys.argv[1])
con.execute('CREATE TABLE _cf_KV(key TEXT PRIMARY KEY, value BLOB)')
for f in sorted(glob.glob(os.path.join(sys.argv[2], '*.sql'))):
    con.executescript(open(f).read())
p = 'b0000000-0000-4000-8000-000000000001'
con.execute("insert into profiles (id, email, display_name, handle) values (?, 'ROWDATA-SENTINEL@example.invalid', 'Row Data', 'rowdata')", (p,))
con.execute("insert into email_outbox (template, profile_id, data, status) values ('lab_received', ?, '{\"n\":\"ROWDATA-SENTINEL\"}', 'queued'), ('lab_received', ?, '{}', 'sent')", (p, p))
con.execute("insert into push_outbox (profile_id, heading, body, status) values (?, 'H', 'ROWDATA-SENTINEL', 'queued')", (p,))
i = con.execute("insert into newsletter_issues (subject, body, status) values ('S', 'B', 'sending')").lastrowid
con.execute("insert into newsletter_deliveries (issue_id, profile_id, status) values (?, ?, 'queued')", (i, p))
g = con.execute("insert into guides (profile_id) values (?) returning id", (p,)).fetchone()[0]
con.execute("insert into guide_jobs (guide_id, kind, status, dedupe_key) values (?, 'welcome', 'queued', 'k1'), (?, 'welcome', 'done', 'k2')", (g, g))
con.execute("insert into sessions (token_hash, profile_id, expires_at) values ('hash-ROWDATA-SENTINEL', ?, '2099-01-01T00:00:00Z')", (p,))
con.commit()
PY
}
empty_db() { rm -f "$t/db.sqlite"; python3 -c "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute('CREATE TABLE _cf_KV(key TEXT PRIMARY KEY, value BLOB)'); c.commit()" "$t/db.sqlite"; }
partial_db() { empty_db; python3 -c "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute('CREATE TABLE profiles(id TEXT)'); c.commit()" "$t/db.sqlite"; }

run() { # run <name> [VAR=value...]
  local n="$1"; shift
  mkdir -p "$t/log-$n"
  set +e
  env -i PATH="$t/bin:/usr/local/bin:/usr/bin:/bin" HOME="$t" FAKE_LOG="$t/log-$n" FAKE_DB="$t/db.sqlite" \
    CLOUDFLARE_ACCOUNT_ID=acct CLOUDFLARE_API_TOKEN=TOKEN-SENTINEL GITHUB_STEP_SUMMARY="$t/$n.summary" "$@" bash "$script" > "$t/$n.out" 2>&1
  echo $? > "$t/$n.rc"
  set -e
}
rc() { cat "$t/$1.rc"; }
no_leaks() { ! grep -q -E 'ROWDATA-SENTINEL|TOKEN-SENTINEL|UPDATE|INSERT|https?://' "$t/$1.out" "$t/$1.summary" 2>/dev/null; }
q() { python3 -c "import sqlite3,sys; print(sqlite3.connect(sys.argv[1]).execute(sys.argv[2]).fetchone()[0])" "$t/db.sqlite" "$1"; }

# 1. The loaded copy is prepared.
loaded_db; run ok
[ "$(rc ok)" = 0 ] && pass "prepares the loaded copy" || { fail "prepares the loaded copy"; cat "$t/ok.out"; }
grep -q -E '^Waiting to go out: 0$' "$t/ok.out" && pass "nothing waits to go out" || fail "nothing waits to go out"
grep -q -E '^Sign-in rows left: 0$' "$t/ok.out" && pass "no sign-in rows left" || fail "no sign-in rows left"
grep -q -E '^Synthetic testers: 3$' "$t/ok.out" && pass "three testers" || fail "three testers"
[ "$(q "select count(*) from email_outbox where status = 'sent'")" = 1 ] && pass "sent history kept" || fail "sent history kept"
[ "$(q "select count(*) from profiles where email like 'ROWDATA%'")" = 1 ] && pass "members untouched" || fail "members untouched"
neutralize_line=$(grep -n -- '--file .*neutralize-outboxes.sql' "$t/log-ok/wrangler.args" | cut -d: -f1)
testers_line=$(grep -n -- '--file .*synthetic-testers.sql' "$t/log-ok/wrangler.args" | cut -d: -f1)
[ -n "$neutralize_line" ] && [ -n "$testers_line" ] && [ "$neutralize_line" -lt "$testers_line" ] && pass "neutralize runs first, then the testers" || fail "neutralize runs first, then the testers"
! grep -v -q -E '^d1 execute ifc-community-rehearsal ' "$t/log-ok/wrangler.args" && pass "every wrangler call targets ifc-community-rehearsal only" || fail "every wrangler call targets ifc-community-rehearsal only"
! grep -q -i -E 'migrations|export|import' "$t/log-ok/wrangler.args" && pass "no migrations, export or import" || fail "no migrations, export or import"
no_leaks ok && pass "prints no SQL, row data, token or link" || fail "prints no SQL, row data, token or link"

# 2. Running it again is safe (the testers are not duplicated).
run again
[ "$(rc again)" = 0 ] && [ "$(q "select count(*) from profiles where email like '%@rehearsal.test'")" = 3 ] && pass "safe to run twice" || fail "safe to run twice"

# 3. An empty target is refused, and nothing is run on it.
empty_db; run empty
[ "$(rc empty)" != 0 ] && grep -q 'no user tables' "$t/empty.out" && pass "refuses an empty target" || fail "refuses an empty target"
! grep -q -- '--file' "$t/log-empty/wrangler.args" && pass "runs no file on an empty target" || fail "runs no file on an empty target"

# 4. A half-loaded target is refused.
partial_db; run partial
[ "$(rc partial)" != 0 ] && grep -q 'missing tables' "$t/partial.out" && pass "refuses a half-loaded target" || fail "refuses a half-loaded target"
! grep -q -- '--file' "$t/log-partial/wrangler.args" && pass "runs no file on a half-loaded target" || fail "runs no file on a half-loaded target"

# 5. A wrangler failure stops it without printing the SQL or row data wrangler echoed.
loaded_db; run broken FAKE_WRANGLER_FAIL=1
[ "$(rc broken)" != 0 ] && pass "stops when a file fails" || fail "stops when a file fails"
no_leaks broken && pass "a failure prints no SQL or row data" || fail "a failure prints no SQL or row data"

# 6. Missing credentials stop it before any call.
loaded_db; run nocreds CLOUDFLARE_API_TOKEN=
[ "$(rc nocreds)" != 0 ] && [ ! -s "$t/log-nocreds/wrangler.args" ] && pass "needs the token" || fail "needs the token"

echo
[ "$fails" = 0 ] && echo "All d1-prepare-rehearsal tests passed." || { echo "$fails test(s) failed."; exit 1; }
