#!/usr/bin/env bash
# shellcheck disable=SC2015 # "check && pass || fail" is safe here: pass only echoes, so it always succeeds.
# Tests d1-restore-rehearsal.sh offline: a fake `wrangler` keeps the target database in a local SQLite file (through
# Python's sqlite3) and answers --json the way wrangler 4.165.0 does; a fake `aws` reads a local folder as the bucket.
# Nothing leaves the machine and no real credentials are used.
# Run: bash community-app/scripts/backup/d1-restore-rehearsal.test.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
script="$here/d1-restore-rehearsal.sh"
t="$(mktemp -d)"
trap 'rm -rf "$t"' EXIT
fails=0
pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; fails=$((fails + 1)); }

mkdir -p "$t/bin" "$t/bucket/d1-staging"
cat > "$t/bin/wrangler" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG/wrangler.args"
if [ "${FAKE_WRANGLER_FAIL:-0}" = ghost ] && [[ " $* " == *" --file "* ]]; then  # D1 naming a missing table
  echo "✘ [ERROR] Error in executing SQL: INSERT INTO orphans VALUES('ROWDATA-SENTINEL'): no such table: main.ghost: SQLITE_ERROR [code: 7500]" >&2
  exit 1
fi
if [ "${FAKE_WRANGLER_FAIL:-0}" = auth ] && [[ " $* " == *" --file "* ]]; then  # wrangler 4.165.0's words on a 403
  echo "├ Checking if file needs uploading"
  printf '✘ [ERROR] A request to the Cloudflare API (/accounts/acct/d1/database/uuid-1/import) failed.\n\n  Authentication error [code: 10000]\n' >&2
  exit 1
fi
[ "${FAKE_WRANGLER_FAIL:-0}" = 1 ] && [[ " $* " == *" --file "* ]] && { echo "✘ near \"INSERT\": syntax error in INSERT INTO members VALUES('ROWDATA-SENTINEL') [code: 7500]" >&2; exit 1; }
exec python3 - "$FAKE_DB" "$@" <<'PY'
import json, sqlite3, sys
db, args = sys.argv[1], sys.argv[2:]
import os
con = sqlite3.connect(db); con.row_factory = sqlite3.Row
con.execute("PRAGMA foreign_keys=ON")  # remote D1 always enforces foreign keys
def d1_error(e):  # D1's import error quotes the statement, like the real one
    print(f"✘ [ERROR] Error in executing SQL: INSERT INTO x VALUES('ROWDATA-SENTINEL'): {e}: SQLITE_ERROR [code: 7500]", file=sys.stderr)
    sys.exit(1)
if "--file" in args:
    sql = open(args[args.index("--file") + 1]).read()
    print("🌀 Executing on remote database ifc-community-rehearsal (fake):"); print("├ Checking if file needs uploading")
    print("│ 🌀 Uploading complete.")
    try:
        # The remote import did not keep PRAGMA defer_foreign_keys (run 48985198742): each row is checked at once.
        sql = "\n".join(l for l in sql.split("\n") if not l.upper().startswith("PRAGMA DEFER_FOREIGN_KEYS"))
        con.executescript("BEGIN;" + sql + ";COMMIT;")
    except sqlite3.Error as e:
        con.rollback(); d1_error(e)
    print("🚣 Executed commands successfully.")
else:
    cmd = args[args.index("--command") + 1]
    if cmd.strip().rstrip(";").count(";"):  # several statements
        if os.environ.get("FAKE_SEQ_REFUSE") == "1" and "sqlite_sequence" in cmd:
            print("✘ [ERROR] not authorized to use sqlite_sequence: SQLITE_AUTH [code: 7500]", file=sys.stderr); sys.exit(1)
        con.executescript(cmd); con.commit()
        print(json.dumps([{"results": [], "success": True, "meta": {}}] * cmd.count(";"), indent=2))
    else:
        # Limits seen on remote D1: a compound SELECT with many terms is refused; 60 scalar subqueries were fine.
        if cmd.upper().count("UNION ALL") + 1 > int(os.environ.get("FAKE_COMPOUND_LIMIT", "5")):
            print("✘ [ERROR] too many terms in compound SELECT: SQLITE_ERROR [code: 7500]", file=sys.stderr); sys.exit(1)
        if cmd.upper().count("(SELECT COUNT(*)") > 60:
            print("✘ [ERROR] too many columns in result set: SQLITE_ERROR [code: 7500]", file=sys.stderr); sys.exit(1)
        rows = [dict(r) for r in con.execute(cmd)]
        print(json.dumps([{"results": rows, "success": True, "meta": {"duration": 0}}], indent=2))
PY
EOF
cat > "$t/bin/aws" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG/aws.args"
args=(); for a in "$@"; do case "$a" in --endpoint-url|--only-show-errors|--recursive) ;; https://*) ;; *) args+=("$a");; esac; done
loc() { local p="${1#s3://}"; echo "$FAKE_BUCKET/${p#*/}"; }
case "${args[1]}" in
  cp) src="${args[2]}"; dst="${args[3]}"; [[ "$src" == s3://* ]] && src="$(loc "$src")"; [ -e "$src" ] || exit 1; cp "$src" "$dst" ;;
  *) exit 9 ;;
esac
EOF
chmod +x "$t/bin/wrangler" "$t/bin/aws"

# A backup folder shaped like `wrangler d1 export` writes it: each table's CREATE then its rows, with a child table
# (posts) before the parent it references (members), an AUTOINCREMENT table whose sqlite_sequence (50) is above its
# largest id (rows deleted from the end), a trigger with a BEGIN ... END body, a table with a quote in its name, and
# row data with a ';' inside a string. Also: a self-reference to a later row (threads), and a two-table cycle shaped
# like comments/posts (ccomments.post NOT NULL -> cposts, cposts.best nullable -> ccomments), listed child first,
# written with column lists the way the export writes rows.
make_backup() { # make_backup <folder> [extra statement]
  local d="$t/bucket/d1-staging/$1"; mkdir -p "$d"
  printf '%s\n' "PRAGMA defer_foreign_keys=TRUE;" \
    'CREATE TABLE posts(id TEXT PRIMARY KEY, author TEXT REFERENCES members(id));' \
    "INSERT INTO posts VALUES('p1','m1');" \
    'CREATE TABLE members(id TEXT PRIMARY KEY, email TEXT);' \
    "INSERT INTO members VALUES('m1','ROWDATA-SENTINEL@example.invalid');" "INSERT INTO members VALUES('m2','x;y@example.invalid');" \
    'CREATE TABLE "it'"'"'s"(x);' "INSERT INTO \"it's\" VALUES(1);" \
    'CREATE TABLE logs(n INTEGER PRIMARY KEY AUTOINCREMENT, what TEXT);' "INSERT INTO logs VALUES(1,'a');" "INSERT INTO logs VALUES(2,'b');" \
    'CREATE TABLE threads(id TEXT PRIMARY KEY, parent TEXT REFERENCES threads(id));' \
    "INSERT INTO threads VALUES('t1','t2');" "INSERT INTO threads VALUES('t2',NULL);" \
    'CREATE TABLE IF NOT EXISTS "ccomments" ("id" text not null, "post" text not null, primary key ("id"), foreign key ("post") references "cposts" ("id") on delete cascade);' \
    "INSERT INTO \"ccomments\" (\"id\",\"post\") VALUES('c1','q1');" \
    'CREATE TABLE IF NOT EXISTS "cposts" ("id" text not null, "best" text, primary key ("id"), foreign key ("best") references "ccomments" ("id") on delete set null);' \
    "INSERT INTO \"cposts\" (\"id\",\"best\") VALUES('q1','c1');" \
    ${2:+"$2"} \
    'DELETE FROM sqlite_sequence;' "INSERT INTO \"sqlite_sequence\" (\"name\",\"seq\") VALUES('logs',50);" \
    'CREATE INDEX posts_author ON posts(author);' \
    'CREATE TRIGGER logs_ro BEFORE UPDATE ON logs' 'begin' "select raise(abort, 'read only; really');" 'end;' \
    | gzip -9 -n > "$d/ifc-community-staging.sql.gz"
  (cd "$d" && sha256sum ifc-community-staging.sql.gz > SHA256SUMS)
}
seq_of() { python3 -c "import sqlite3,sys; r=sqlite3.connect(sys.argv[1]).execute(\"SELECT seq FROM sqlite_sequence WHERE name='logs'\").fetchone(); print(r[0] if r else 'none')" "$t/db.sqlite"; }
fresh_db() { rm -f "$t/db.sqlite"; python3 -c "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute('CREATE TABLE _cf_KV(key TEXT PRIMARY KEY, value BLOB)'); c.commit()" "$t/db.sqlite"; }

run() { # run <name> [VAR=value...]
  local n="$1"; shift
  mkdir -p "$t/log-$n"
  set +e
  env -i PATH="$t/bin:/usr/local/bin:/usr/bin:/bin" HOME="$t" FAKE_LOG="$t/log-$n" FAKE_BUCKET="$t/bucket" FAKE_DB="$t/db.sqlite" \
    CLOUDFLARE_ACCOUNT_ID=acct CLOUDFLARE_API_TOKEN=TOKEN-SENTINEL R2_ACCESS_KEY_ID=KEYID-SENTINEL \
    R2_SECRET_ACCESS_KEY=SECRET-SENTINEL GITHUB_STEP_SUMMARY="$t/$n.summary" "$@" bash "$script" > "$t/$n.out" 2>&1
  echo $? > "$t/$n.rc"
  set -e
}
rc() { cat "$t/$1.rc"; }
# Statement text (INSERT INTO <table>, VALUES(...)) would be a leak; the inventory's bare counts such as
# "INSERT INTO 3" are not. (Table names may contain quotes and are printed with their counts on purpose.)
no_leaks() { ! grep -q -E "ROWDATA-SENTINEL|TOKEN-SENTINEL|KEYID-SENTINEL|SECRET-SENTINEL|INSERT INTO [^0-9]|VALUES ?\\(|https?://" "$t/$1.out" "$t/$1.summary" 2>/dev/null; }
F=ifc-community-staging-2026-12-12T0829Z
make_backup "$F"

# 1. A good backup into an empty target (only _cf_KV).
fresh_db; run ok BACKUP_FOLDER="$F"
[ "$(rc ok)" = 0 ] && pass "loads into an empty target" || { fail "loads into an empty target"; cat "$t/ok.out"; }
grep -q -E '^members +2$' "$t/ok.out" && grep -q -E '^posts +1$' "$t/ok.out" && pass "prints table name and row count" || fail "prints table name and row count"
grep -q -E "^it's +1$" "$t/ok.out" && pass "counts a table with a quote in its name" || fail "counts a table with a quote in its name"
grep -q -E 'Seconds: download [0-9]+, check [0-9]+, load [0-9]+' "$t/ok.out" && pass "prints elapsed seconds" || fail "prints elapsed seconds"
grep -q -E 'Dump: [0-9]+ bytes' "$t/ok.out" && pass "prints the loaded file size" || fail "prints the loaded file size"
grep -q -- "d1 execute ifc-community-rehearsal --remote --yes --file" "$t/log-ok/wrangler.args" && pass "loads with d1 execute --remote --file" || fail "loads with d1 execute --remote --file"
! grep -v -q -E '^d1 execute ifc-community-rehearsal ' "$t/log-ok/wrangler.args" && pass "every wrangler call targets ifc-community-rehearsal only" || fail "every wrangler call targets ifc-community-rehearsal only"
! grep -q -i -E 'migrations|export' "$t/log-ok/wrangler.args" && pass "no migrations" || fail "no migrations"
no_leaks ok && pass "prints no SQL, row data, secrets or links" || fail "prints no SQL, row data, secrets or links"

[ "$(seq_of)" = 50 ] && grep -q -E '^sqlite_sequence: 1 of 1 tables at or above' "$t/ok.out" && pass "sqlite_sequence written back to the backup's value" || { fail "sqlite_sequence written back to the backup's value"; grep -i sequence "$t/ok.out"; }
grep -q -E '^Foreign keys pointing at a later table in the export order: 2$' "$t/ok.out" \
  && grep -q -E '^Self-referencing foreign keys: 1; rows pointing at a later row: 1$' "$t/ok.out" \
  && grep -q -E '^Cycles between tables: 1 \(ccomments <-> cposts\)$' "$t/ok.out" \
  && grep -q -E '^References left empty on insert and set after all rows: 2$' "$t/ok.out" \
  && grep -q -E '^sqlite_sequence statements: 2 \(set aside\)$' "$t/ok.out" \
  && grep -q -E '^Offline check: loads into SQLite with foreign keys enforced and no deferral$' "$t/ok.out" \
  && pass "reports forward references, self-references, cycles (names) and the offline check" || { fail "reports forward references, self-references, cycles (names) and the offline check"; grep -E 'Foreign|Self|Cycles|References|sqlite_sequence st|Offline' "$t/ok.out"; }
vals="$(python3 -c "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute(\"SELECT parent FROM threads WHERE id='t1'\").fetchone()[0], c.execute(\"SELECT best FROM cposts WHERE id='q1'\").fetchone()[0], c.execute('PRAGMA foreign_key_check').fetchall() == [])" "$t/db.sqlite")"
[ "$vals" = "t2 c1 True" ] && pass "self-reference and cycle values are set after the load; no orphans" || fail "self-reference and cycle values are set after the load; no orphans ($vals)"

# 1b. The fixture is realistic: loaded as exported (child rows before the parent table), the fake D1 refuses it.
fresh_db; gunzip -c "$t/bucket/d1-staging/$F/ifc-community-staging.sql.gz" > "$t/raw.sql"
mkdir -p "$t/log-raw"; set +e
FAKE_LOG="$t/log-raw" FAKE_DB="$t/db.sqlite" "$t/bin/wrangler" d1 execute ifc-community-rehearsal --remote --yes --file "$t/raw.sql" > /dev/null 2> "$t/raw.err"; raw_rc=$?; set -e
[ "$raw_rc" = 1 ] && grep -q "no such table: main.members" "$t/raw.err" && pass "the export order fails on a foreign-key-enforcing D1" || fail "the export order fails on a foreign-key-enforcing D1"
# ... and so does the previous fix (every CREATE TABLE first, rows in export order), without deferral.
python3 - "$t/raw.sql" "$t/creates-first.sql" <<'PY'
import sys
lines = open(sys.argv[1]).read().split("\n")
creates = [l for l in lines if l.startswith("CREATE TABLE")]
print("\n".join([lines[0]] + creates + [l for l in lines[1:] if not l.startswith("CREATE TABLE")]), file=open(sys.argv[2], "w"))
PY
fresh_db; set +e
FAKE_LOG="$t/log-raw" FAKE_DB="$t/db.sqlite" "$t/bin/wrangler" d1 execute ifc-community-rehearsal --remote --yes --file "$t/creates-first.sql" > /dev/null 2> "$t/cf.err"; cf_rc=$?; set -e
[ "$cf_rc" = 1 ] && grep -q "FOREIGN KEY constraint failed" "$t/cf.err" && pass "tables-first with rows in export order still fails (FOREIGN KEY constraint failed)" || fail "tables-first with rows in export order still fails (FOREIGN KEY constraint failed)"

# 1c. STRIP_SQLITE_SEQUENCE=0 loads the dump's own sqlite_sequence statements (after the rows).
fresh_db; run keep BACKUP_FOLDER="$F" STRIP_SQLITE_SEQUENCE=0
[ "$(rc keep)" = 0 ] && [ "$(seq_of)" = 50 ] && pass "STRIP_SQLITE_SEQUENCE=0 loads and keeps the backup's value" || { fail "STRIP_SQLITE_SEQUENCE=0 loads and keeps the backup's value"; cat "$t/keep.out"; }
run badopt BACKUP_FOLDER="$F" STRIP_SQLITE_SEQUENCE=yes
[ "$(rc badopt)" = 2 ] && pass "refuses an unknown STRIP_SQLITE_SEQUENCE value" || fail "refuses an unknown STRIP_SQLITE_SEQUENCE value"

# 1d. If D1 refuses writing sqlite_sequence, the load still counts as done, with a warning.
fresh_db; run seqno BACKUP_FOLDER="$F" FAKE_SEQ_REFUSE=1
[ "$(rc seqno)" = 0 ] && grep -q 'continue from max(rowid)+1' "$t/seqno.out" && grep -q 'SQLITE_AUTH' "$t/seqno.out" && [ "$(seq_of)" = 2 ] \
  && pass "a refused sqlite_sequence write warns (ids continue from max(rowid)+1)" || { fail "a refused sqlite_sequence write warns (ids continue from max(rowid)+1)"; cat "$t/seqno.out"; }
no_leaks seqno && pass "the sqlite_sequence warning prints no SQL or data" || fail "the sqlite_sequence warning prints no SQL or data"

# 1e. A table the dump really lacks: the diagnostic names it, and still prints no SQL, data or quotes.
G=ifc-community-staging-2026-12-10T0737Z; make_backup "$G" "CREATE TABLE orphans(id TEXT, g TEXT REFERENCES ghost(id)); INSERT INTO orphans VALUES('o1','g1');"
fresh_db; run ghost BACKUP_FOLDER="$G"
[ "$(rc ghost)" = 1 ] && grep -q 'Offline check failed .*no such table: main.ghost. Not loading' "$t/ghost.out" && [ ! -e "$t/log-ghost/wrangler.args" ] \
  && pass "the offline check stops a dump that cannot load, before the target is touched" || { fail "the offline check stops a dump that cannot load, before the target is touched"; cat "$t/ghost.out"; }
no_leaks ghost && ! grep -q "['\"]" "$t/ghost.out" && pass "the offline-check message prints no SQL, data or quotes" || fail "the offline-check message prints no SQL, data or quotes"
fresh_db; run ghost BACKUP_FOLDER="$F" FAKE_WRANGLER_FAIL=ghost
[ "$(rc ghost)" = 1 ] && grep -q -E '^Diagnostic \(safe\): .*no such table: main\.ghost' "$t/ghost.out" && pass "the diagnostic names the missing table" || { fail "the diagnostic names the missing table"; cat "$t/ghost.out"; }
no_leaks ghost && ! grep -q "['\"]" "$t/ghost.out" && pass "the named-table diagnostic prints no SQL, data or quotes" || fail "the named-table diagnostic prints no SQL, data or quotes"

# 1f. A cycle of NOT NULL foreign keys cannot be broken: refused with the names, before the target is touched.
X=ifc-community-staging-2026-12-09T0737Z
make_backup "$X" 'CREATE TABLE xa(id TEXT PRIMARY KEY, b TEXT NOT NULL REFERENCES xb(id)); CREATE TABLE xb(id TEXT PRIMARY KEY, a TEXT NOT NULL REFERENCES xa(id));'
fresh_db; run cycle BACKUP_FOLDER="$X"
[ "$(rc cycle)" = 1 ] && grep -q 'Not loading: a cycle between tables xa, xb cannot be broken' "$t/cycle.out" && [ ! -e "$t/log-cycle/wrangler.args" ] \
  && pass "an unbreakable cycle is refused with its table names, before the target" || { fail "an unbreakable cycle is refused with its table names, before the target"; cat "$t/cycle.out"; }

# 1g. Row counts work past D1's compound-SELECT limit, in chunks; the old UNION ALL query would be refused.
fresh_db; run chunk BACKUP_FOLDER="$F" COUNT_CHUNK=3
[ "$(rc chunk)" = 0 ] && [ "$(grep -c -- '--command SELECT (SELECT COUNT' "$t/log-chunk/wrangler.args")" -ge 3 ] \
  && diff <(sed -n '/^5\. Row counts/,/^Done/p' "$t/ok.out") <(sed -n '/^5\. Row counts/,/^Done/p' "$t/chunk.out") > /dev/null \
  && pass "row counts in chunks of 3 match the single-chunk counts" || { fail "row counts in chunks of 3 match the single-chunk counts"; cat "$t/chunk.out"; }
set +e; FAKE_LOG="$t/log-chunk" FAKE_DB="$t/db.sqlite" "$t/bin/wrangler" d1 execute ifc-community-rehearsal --remote --json \
  --command "SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6" > /dev/null 2> "$t/union.err"; urc=$?; set -e
[ "$urc" = 1 ] && grep -q "too many terms in compound SELECT" "$t/union.err" && pass "the fake D1 refuses a long compound SELECT, like D1" || fail "the fake D1 refuses a long compound SELECT, like D1"
run badchunk BACKUP_FOLDER="$F" COUNT_CHUNK=0
[ "$(rc badchunk)" = 2 ] && [ ! -e "$t/log-badchunk/aws.args" ] && pass "refuses COUNT_CHUNK=0 before downloading" || fail "refuses COUNT_CHUNK=0 before downloading"

# 1h. The target comes only from the allowlist; production also needs CONFIRM_TARGET=ifc-community-prod.
for tgt in ifc-community-staging ifc-community-dev "ifc-community-prod;x" ""; do
  run tgt BACKUP_FOLDER="$F" RESTORE_TARGET="$tgt" CONFIRM_TARGET="$tgt"
  if { [ -z "$tgt" ] && [ "$(rc tgt)" != 2 ]; } || { [ -n "$tgt" ] && [ "$(rc tgt)" = 2 ] && [ ! -e "$t/log-tgt/aws.args" ]; }; then
    pass "RESTORE_TARGET '$tgt' handled by the allowlist"; else fail "RESTORE_TARGET '$tgt' handled by the allowlist"; cat "$t/tgt.out"; fi
  rm -rf "$t/log-tgt"
done
for c in "" ifc-community-rehearsal IFC-COMMUNITY-PROD "ifc-community-prod "; do
  run conf BACKUP_FOLDER="$F" RESTORE_TARGET=ifc-community-prod CONFIRM_TARGET="$c"
  [ "$(rc conf)" = 2 ] && grep -q 'needs CONFIRM_TARGET=ifc-community-prod' "$t/conf.out" && [ ! -e "$t/log-conf/aws.args" ] \
    && pass "production refused with confirm '$c'" || fail "production refused with confirm '$c'"
  rm -rf "$t/log-conf"
done
fresh_db; run prod BACKUP_FOLDER="$F" RESTORE_TARGET=ifc-community-prod CONFIRM_TARGET=ifc-community-prod
[ "$(rc prod)" = 0 ] && ! grep -v -q -E '^d1 execute ifc-community-prod ' "$t/log-prod/wrangler.args" \
  && pass "a confirmed production run targets ifc-community-prod only" || { fail "a confirmed production run targets ifc-community-prod only"; cat "$t/prod.out"; }
run prodfull BACKUP_FOLDER="$F" RESTORE_TARGET=ifc-community-prod CONFIRM_TARGET=ifc-community-prod
[ "$(rc prodfull)" = 1 ] && grep -q "refusing to load over it" "$t/prodfull.out" && ! grep -q -- "--file" "$t/log-prodfull/wrangler.args" \
  && pass "production keeps the empty-target guard" || fail "production keeps the empty-target guard"
fresh_db; run envprod BACKUP_FOLDER="$F" TARGET=ifc-community-prod D1_DATABASE=ifc-community-prod CONFIRM_TARGET=ifc-community-prod
[ "$(rc envprod)" = 0 ] && ! grep -q 'ifc-community-prod' "$t/log-envprod/wrangler.args" \
  && pass "without RESTORE_TARGET the target stays ifc-community-rehearsal" || fail "without RESTORE_TARGET the target stays ifc-community-rehearsal"

# 1i. restore-d1-production.yml's first step refuses anything but confirm=ifc-community-prod (run as written there).
wf="$here/../../../.github/workflows/restore-d1-production.yml"
python3 - "$wf" > "$t/confirm-step.sh" <<'PY'
import re, sys
m = re.search(r"- name: Check the confirmation.*?run: \|\n(.*?)\n      - uses", open(sys.argv[1]).read(), re.S)
print("\n".join(l[10:] for l in m.group(1).splitlines()))
PY
for c in ifc-community-prod "" ifc-community-rehearsal IFC-COMMUNITY-PROD "ifc-community-prod "; do
  set +e; env CONFIRM="$c" BACKUP_FOLDER="$F" HAS_ACCOUNT=true HAS_TOKEN=true HAS_KEY_ID=true HAS_SECRET=true bash "$t/confirm-step.sh" > /dev/null 2>&1; crc=$?; set -e
  if { [ "$c" = ifc-community-prod ] && [ "$crc" = 0 ]; } || { [ "$c" != ifc-community-prod ] && [ "$crc" = 1 ]; }; then
    pass "production workflow confirm '$c' -> exit $crc"; else fail "production workflow confirm '$c' -> exit $crc"; fi
done

# 2. The target already holds data: refused before any load.
fresh_db; run fill BACKUP_FOLDER="$F"; [ "$(rc fill)" = 0 ] || { fail "loads a copy before the refusal test"; cat "$t/fill.out"; }
run full BACKUP_FOLDER="$F"
[ "$(rc full)" = 1 ] && grep -q "refusing to load over it" "$t/full.out" && pass "refuses a target that holds tables" || fail "refuses a target that holds tables"
! grep -q -- "--file" "$t/log-full/wrangler.args" && pass "never loads over data" || fail "never loads over data"

# 3. A changed dump fails the checksum, before the target is touched.
B=ifc-community-staging-2026-12-11T0737Z; make_backup "$B"
printf 'tampered' | gzip >> "$t/bucket/d1-staging/$B/ifc-community-staging.sql.gz"
fresh_db; run bad BACKUP_FOLDER="$B"
[ "$(rc bad)" = 1 ] && grep -q "Checksum mismatch" "$t/bad.out" && pass "fails on a checksum mismatch" || fail "fails on a checksum mismatch"
[ ! -e "$t/log-bad/wrangler.args" ] && pass "mismatch never calls wrangler" || fail "mismatch never calls wrangler"

# 4. Bad folder names are refused before anything is downloaded.
for f in "../d1-staging/$F" "ifc-community-prod-2026-12-12T0829Z" "$F/" "ifc-community-staging-2026-12-12T0829Z;x" ""; do
  run name BACKUP_FOLDER="$f"
  if [ "$(rc name)" != 0 ] && [ ! -e "$t/log-name/aws.args" ]; then pass "refuses folder '$f'"; else fail "refuses folder '$f'"; fi
  rm -rf "$t/log-name"
done

# 5. The target can't be set from outside.
fresh_db; run env BACKUP_FOLDER="$F" TARGET=ifc-community-prod D1_DATABASE=ifc-community-prod
! grep -q 'ifc-community-prod' "$t/log-env/wrangler.args" && pass "TARGET/D1_DATABASE in the environment are ignored" || fail "TARGET/D1_DATABASE in the environment are ignored"

# 6. A failing load prints no SQL or row data from wrangler's error.
fresh_db; run fail BACKUP_FOLDER="$F" FAKE_WRANGLER_FAIL=1
[ "$(rc fail)" = 1 ] && pass "a failed load fails the run" || fail "a failed load fails the run"
grep -q -E '^Diagnostic \(safe\): wrangler exit 1; stage: .*error tokens: .*\[code: 7500\].*syntax error' "$t/fail.out" && pass "a failed load prints a safe diagnostic with the error code" || { fail "a failed load prints a safe diagnostic with the error code"; cat "$t/fail.out"; }
grep -q -E '^Dump statements: CREATE INDEX 1; CREATE TABLE 7; CREATE TRIGGER 1; DELETE FROM 1; INSERT INTO 11; PRAGMA 1$' "$t/ok.out" && pass "prints the dump inventory (counts only)" || fail "prints the dump inventory (counts only)"
grep -q -E '^Dump longest line: [0-9]+ bytes; lines over 100000 bytes \(D1 statement limit\): 0$' "$t/ok.out" && pass "reports the longest statement line" || fail "reports the longest statement line"
no_leaks fail && ! grep -q "['\"]" "$t/fail.out" && pass "a failed load prints no SQL, row data or quotes" || { fail "a failed load prints no SQL, row data or quotes"; cat "$t/fail.out"; }

# 7. An auth failure is told apart from an SQL error.
fresh_db; run auth BACKUP_FOLDER="$F" FAKE_WRANGLER_FAIL=auth
grep -q -E '^Diagnostic \(safe\): wrangler exit 1; stage: import started \(init\); error tokens: \[code: 10000\]; A request to the Cloudflare API; Authentication error$' "$t/auth.out" \
  && pass "an auth failure shows code 10000 and the stage" || { fail "an auth failure shows code 10000 and the stage"; cat "$t/auth.out"; }

[ "$fails" -eq 0 ] && echo "All d1-restore-rehearsal tests passed" || { echo "$fails test(s) failed"; exit 1; }
