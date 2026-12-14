#!/usr/bin/env bash
# shellcheck disable=SC2015,SC2181,SC2016  # A && ok || no is intended in this test style; $? is read right after run.
# Tests for cf-build.sh with stand-in npx/npm/pnpm/git: no network, nothing deployed.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT_SRC="$HERE/cf-build.sh"
pass=0; fail=0
ok() { pass=$((pass+1)); echo "ok - $1"; }
no() { fail=$((fail+1)); echo "not ok - $1"; }

SHA=0123456789abcdef0123456789abcdef01234567
OTHER=89abcdef0123456789abcdef0123456789abcdef

# A fake community-app tree with the script at scripts/release/ and stub tools on PATH that log their calls.
setup() {
  T="$(mktemp -d)"; A="$T/community-app"
  mkdir -p "$A/scripts/release" "$A/cloudflare/data" "$A/cloudflare/media" "$T/bin"
  cp "$SCRIPT_SRC" "$A/scripts/release/cf-build.sh"
  echo '{ "binding": "DB", "database_name": "ifc-community-prod", "database_id": "ae24c849-6207-4401-9a81-ca80f885cb1e" }' > "$A/cloudflare/data/wrangler.jsonc"
  LOG="$T/log"; : > "$LOG"
  echo '{ "scripts": { "test": "node --test test/a.test.mjs test/b.test.mjs" } }' > "$A/cloudflare/data/package.json"
  # node: the real one evaluates `node -e` (reading package.json); `node --test` is only logged; the staging isolation
  # check (tested on its own in check-staging.test.mjs) is logged and fails when FAKE_ISOLATION_FAIL is set.
  cat > "$T/bin/node" <<EOF
#!/usr/bin/env bash
if [ "\$1" = -e ]; then exec $(command -v node) "\$@"; fi
echo "node \$*" >> "$LOG"
case "\$1" in *check-staging.mjs) [ -z "\${FAKE_ISOLATION_FAIL:-}" ] || { echo "staging is not safe to deploy" >&2; exit 1; } ;; esac
exit 0
EOF
  for t in npm pnpm npx; do
    printf '#!/usr/bin/env bash\necho "%s $*" >> "%s"\n' "$t" "$LOG" > "$T/bin/$t"
  done
  # pnpm build writes dist/index.html, plus a Supabase host when FAKE_SUPABASE is set.
  cat > "$T/bin/pnpm" <<EOF
#!/usr/bin/env bash
echo "pnpm \$* VITE_BACKEND=\${VITE_BACKEND:-} DATA=\${VITE_DATA_URL:-} MEDIA=\${VITE_MEDIA_URL:-} OAUTH=\${VITE_OAUTH_PROVIDERS-unset} SITE=\${VITE_SITE_ENV:-}" >> "$LOG"
if [ "\$1" = build ]; then mkdir -p dist; echo '<html>' > dist/index.html
  [ -n "\${FAKE_SUPABASE:-}" ] && echo 'x="https://abcdefghijklmnopqrst.supabase.co"' > dist/app.js
  [ -n "\${FAKE_BUNDLE_URL:-}" ] && echo "x=\"\$FAKE_BUNDLE_URL/x\"" > dist/other.js; fi
[ "\$1" = test ] && [ -n "\${FAKE_TEST_FAIL:-}" ] && exit 1
exit 0
EOF
  # npx wrangler: every call is logged. `secret list` prints FAKE_SECRETS (default: no secrets, so they get made once),
  # or fails (FAKE_LIST_FAIL), or prints something that is not JSON (FAKE_LIST_GARBAGE).
  cat > "$T/bin/npx" <<EOF
#!/usr/bin/env bash
echo "npx \$*" >> "$LOG"
case "\$*" in
  *"secret list"*)
    [ -n "\${FAKE_LIST_FAIL:-}" ] && { echo "Authentication error [code: 10000]" >&2; exit 1; }
    [ -n "\${FAKE_LIST_GARBAGE:-}" ] && { echo "Something went wrong"; exit 0; }
    echo "\${FAKE_SECRETS:-[]}" ;;
  *"secret put"*) cat >/dev/null ;;
esac
exit 0
EOF
  # git: fetch succeeds unless FAKE_NO_FETCH; merge-base says the sha is on main unless it is OTHER.
  cat > "$T/bin/git" <<EOF
#!/usr/bin/env bash
case "\$*" in
  *"rev-parse HEAD"*) echo $SHA ;;
  *fetch*) [ -z "\${FAKE_NO_FETCH:-}" ] ;;
  *merge-base*) [[ "\$*" != *$OTHER* ]] ;;
esac
EOF
  chmod +x "$T/bin/"*
}
run() { (cd "$A" && PATH="$T/bin:/usr/bin:/bin" WORKERS_CI_COMMIT_SHA="${CISHA-$SHA}" bash scripts/release/cf-build.sh "$@") < /dev/null > "$T/out" 2>&1; }

setup; run data-check; rc=$?
[ $rc -eq 0 ] && grep -q '^npm ci' "$LOG" && grep -q '^node --test --test-concurrency=2 test/a.test.mjs test/b.test.mjs' "$LOG" && ok "data-check installs and runs the data Worker test files two at a time" || no "data-check ($rc)"
grep -q 'is on main' "$T/out" && ok "data-check confirms the commit is on main" || no "on-main message"

setup; sed -i 's/ae24c849-6207-4401-9a81-ca80f885cb1e/00000000-0000-0000-0000-000000000000/' "$A/cloudflare/data/wrangler.jsonc"
run data-check; [ $? -ne 0 ] && ! grep -q '^npm' "$LOG" && ok "placeholder database id refuses before any test" || no "placeholder"

setup; CISHA=$OTHER run data-check; [ $? -ne 0 ] && grep -q 'is not on main' "$T/out" && ok "a commit not on main is refused" || no "not on main"
setup; CISHA=abc123 run app-check; [ $? -ne 0 ] && ! grep -q '^pnpm' "$LOG" && ok "a short or missing sha is refused" || no "short sha"
setup; FAKE_NO_FETCH=1 run data-check; [ $? -eq 0 ] && grep -q 'WARNING: could not fetch' "$T/out" && ok "main not fetchable: warns and goes on" || no "no fetch"

setup; run data-deploy; rc=$?
[ $rc -eq 0 ] && grep -q 'wrangler@4.165.0 deploy --env production' "$LOG" && grep -q 'secret put AUTH_SECRET --env production' "$LOG" && ok "data-deploy deploys production and makes AUTH_SECRET once" || no "data-deploy ($rc)"

setup; run app-check; rc=$?
order=$(grep -oE '^pnpm (install|typecheck|test|build)' "$LOG" | tr '\n' ' ')
[ $rc -eq 0 ] && [ "$order" = "pnpm install pnpm typecheck pnpm test pnpm build " ] && ok "app-check: install, types, tests, build in that order" || no "app-check order '$order' ($rc)"
grep -q '^pnpm build VITE_BACKEND=cloudflare' "$LOG" && ok "the build uses the production settings" || no "prod settings"

setup; FAKE_TEST_FAIL=1 run app-check; [ $? -ne 0 ] && ! grep -q '^pnpm build' "$LOG" && ok "failing app tests stop before the build" || no "test failure"
setup; FAKE_SUPABASE=1 run app-check; [ $? -ne 0 ] && grep -q 'names a Supabase project' "$T/out" && ok "a Supabase host in the bundle fails the build" || no "supabase grep"

setup; run app-deploy; [ $? -ne 0 ] && ! grep -q '^npx' "$LOG" && ok "app-deploy refuses without a built dist" || no "no dist"
setup; mkdir -p "$A/dist"; echo x > "$A/dist/index.html"; run app-deploy; rc=$?
[ $rc -eq 0 ] && grep -q 'deploy --env production' "$LOG" && grep -q "pages deploy dist --project-name ifc-community-prod --branch main --commit-hash $SHA" "$LOG" && grep -q 'secret put MEDIA_SIGNING_KEY' "$LOG" \
  && ok "app-deploy deploys media, makes MEDIA_SIGNING_KEY once, then Pages for the built commit" || no "app-deploy ($rc)"

# A failed or unreadable secret listing must never be read as "missing": no secret put, and the step fails.
for step in data-deploy app-deploy; do
  for mode in FAKE_LIST_FAIL FAKE_LIST_GARBAGE; do
    setup; mkdir -p "$A/dist"; echo x > "$A/dist/index.html"
    export "$mode=1"; run "$step"; rc=$?; unset "$mode"
    [ $rc -ne 0 ] && ! grep -q 'secret put' "$LOG" && grep -q 'left unchanged' "$T/out" \
      && ok "$step: $mode -> fails, no secret replaced" || no "$step: $mode (rc=$rc)"
  done
done
setup; FAKE_SECRETS='[{"name":"AUTH_SECRET","type":"secret_text"}]' run data-deploy; rc=$?
[ $rc -eq 0 ] && ! grep -q 'secret put' "$LOG" && grep -q 'AUTH_SECRET already set' "$T/out" && ok "an existing AUTH_SECRET is kept" || no "existing AUTH_SECRET ($rc)"
setup; mkdir -p "$A/dist"; echo x > "$A/dist/index.html"; FAKE_SECRETS='[{"name":"MEDIA_SIGNING_KEY","type":"secret_text"}]' run app-deploy; rc=$?
[ $rc -eq 0 ] && ! grep -q 'secret put' "$LOG" && ok "an existing MEDIA_SIGNING_KEY is kept" || no "existing MEDIA_SIGNING_KEY ($rc)"
setup; FAKE_SECRETS='[{"name":"AUTH_SECRET_OLD","type":"secret_text"}]' run data-deploy; rc=$?
[ $rc -eq 0 ] && grep -q 'secret put AUTH_SECRET --env production' "$LOG" && ok "a similarly named secret does not count as AUTH_SECRET" || no "near-name ($rc)"

# ---------- staging ----------
setup; run data-check; ! grep -q 'check-staging' "$LOG" && ok "production steps do not run the staging check" || no "prod runs staging check"
setup; sed -i 's/ae24c849-6207-4401-9a81-ca80f885cb1e/00000000-0000-0000-0000-000000000000/' "$A/cloudflare/data/wrangler.jsonc"
run data-check-staging; rc=$?
[ $rc -eq 0 ] && grep -q 'check-staging.mjs' "$LOG" && grep -q '^node --test --test-concurrency=2' "$LOG" \
  && ok "data-check-staging: the isolation check, then the data tests (the production placeholder is not its concern)" || no "data-check-staging ($rc)"

for st in data-check-staging app-check-staging data-deploy-staging app-deploy-staging; do
  setup; mkdir -p "$A/dist"; echo x > "$A/dist/index.html"
  FAKE_ISOLATION_FAIL=1 run "$st"; rc=$?
  [ $rc -ne 0 ] && ! grep -qE '^(npm|pnpm|npx)' "$LOG" && ok "$st: a failed isolation check stops before any install, build or deploy" || no "$st isolation (rc=$rc)"
done

setup; run data-deploy-staging; rc=$?
[ $rc -eq 0 ] && grep -q 'wrangler@4.165.0 deploy --env staging$' "$LOG" && grep -q 'secret list --env staging --format json' "$LOG" \
  && grep -q 'secret put AUTH_SECRET --env staging$' "$LOG" && ! grep -q 'production' "$LOG" \
  && ok "data-deploy-staging: deploys ifc-data-staging and makes its own AUTH_SECRET; nothing names production" || no "data-deploy-staging ($rc)"

setup; run app-check-staging; rc=$?
[ $rc -eq 0 ] && grep -q '^pnpm build VITE_BACKEND=cloudflare DATA=https://api-staging.theindiefilmcollective.org MEDIA=https://media-staging.theindiefilmcollective.org OAUTH= SITE=staging$' "$LOG" \
  && ok "app-check-staging: builds with the staging API and media, no OAuth, site staging" || no "app-check-staging ($rc): $(grep '^pnpm build' "$LOG")"
setup; run app-check; grep -q '^pnpm build VITE_BACKEND=cloudflare DATA=https://api.theindiefilmcollective.org MEDIA=https://media.theindiefilmcollective.org OAUTH=google,facebook SITE=live$' "$LOG" \
  && ok "app-check: production settings unchanged" || no "prod build settings: $(grep '^pnpm build' "$LOG")"

setup; FAKE_BUNDLE_URL=https://api.theindiefilmcollective.org run app-check-staging; [ $? -ne 0 ] && grep -q "other environment's API or media" "$T/out" \
  && ok "a staging bundle that names the production API fails" || no "staging bundle with prod API"
setup; FAKE_BUNDLE_URL=https://media-staging.theindiefilmcollective.org run app-check; [ $? -ne 0 ] && grep -q "other environment's API or media" "$T/out" \
  && ok "a production bundle that names the staging media fails" || no "prod bundle with staging media"
setup; FAKE_BUNDLE_URL=https://www.theindiefilmcollective.org run app-check-staging; [ $? -eq 0 ] && ok "links to the public site are fine in a staging bundle" || no "www link"

setup; mkdir -p "$A/dist"; echo x > "$A/dist/index.html"; run app-deploy-staging; rc=$?
[ $rc -eq 0 ] && grep -q 'wrangler@4.165.0 deploy$' "$LOG" && grep -q 'secret put MEDIA_SIGNING_KEY$' "$LOG" \
  && grep -q "pages deploy dist --project-name ifc-staging --branch main --commit-hash $SHA" "$LOG" && ! grep -q 'production\|ifc-community-prod' "$LOG" \
  && ok "app-deploy-staging: deploys ifc-media-staging (top level), its own MEDIA_SIGNING_KEY, then Pages ifc-staging; nothing of production" || no "app-deploy-staging ($rc)"
for mode in FAKE_LIST_FAIL FAKE_LIST_GARBAGE; do
  setup; export "$mode=1"; run data-deploy-staging; rc=$?; unset "$mode"
  [ $rc -ne 0 ] && ! grep -q 'secret put' "$LOG" && grep -q 'staging secrets\|staging secret list' "$T/out" && ok "data-deploy-staging: $mode -> fails, no secret replaced" || no "staging $mode (rc=$rc)"
done

grep -qiE 'migrations? apply|d1 execute' "$SCRIPT_SRC" && no "the script must not touch D1 migrations" || ok "no D1 migration or execute in the script"
setup; run nonsense; [ $? -ne 0 ] && ok "an unknown step is refused" || no "usage"

echo "$pass passed, $fail failed"
[ $fail -eq 0 ]
