#!/usr/bin/env bash
# Release steps for production and staging, run by Cloudflare Workers Builds (free build minutes) instead of GitHub
# Actions. See RELEASE.md next to this file for the build settings and the runbook (staging first, then production).
#
#   Production                                Staging (since 2026-12-14)
#   cf-build.sh data-check                    cf-build.sh data-check-staging      tests (data Worker build, build command)
#   cf-build.sh data-deploy                   cf-build.sh data-deploy-staging     deploy the data Worker (deploy command)
#   cf-build.sh app-check                     cf-build.sh app-check-staging       app types, tests, build (media Worker build)
#   cf-build.sh app-deploy                    cf-build.sh app-deploy-staging      deploy the media Worker and the Pages site
#
#   Production: ifc-data-prod, ifc-media-prod, Pages ifc-community-prod, api. and media.theindiefilmcollective.org.
#   Staging:    ifc-data-staging, ifc-media-staging, Pages ifc-staging, api-staging. and media-staging.; its own D1
#               (ifc-community-staging-demo, demo rows only) and secrets. Every staging step first runs
#               check-staging.mjs, which refuses a staging config that names anything of production or could send.
#
# All builds use root directory community-app. Workers Builds runs the deploy command only if the build command
# succeeded, so a failed test never deploys. There is NO database migration anywhere in this script: migrations are
# applied by hand. Output is step names and tool output only; no secret is printed.
set -euo pipefail

WRANGLER_VERSION=4.165.0
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)" # community-app
DATA_DIR="$APP_DIR/cloudflare/data"
MEDIA_DIR="$APP_DIR/cloudflare/media"
# The target, set from the subcommand (see the end of this file): production or staging.
TARGET=production
wrangler() { npx --yes "wrangler@$WRANGLER_VERSION" "$@"; }
step() { printf '\n== %s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# Make a Worker secret only if it does not exist yet, on the target's Worker. Run from the Worker's directory, with that
# Worker's environment arguments (e.g. --env production; none for the media Worker's staging top level).
# The listing must succeed and parse as a JSON array of secrets before anything is written: a failed or unreadable
# listing (bad token, missing permission, API error) must never be read as "missing", because putting a new value
# would replace the live one (AUTH_SECRET signs every member out; MEDIA_SIGNING_KEY breaks every signed media link).
ensure_secret() {
  local name="$1" list names
  shift
  list="$(wrangler secret list "$@" --format json)" || die "could not list the $TARGET secrets; $name left unchanged"
  names="$(printf '%s' "$list" | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const a = JSON.parse(s); if (!Array.isArray(a)) throw new Error("not a list");
      for (const x of a) { if (!x || typeof x.name !== "string") throw new Error("bad entry"); console.log(x.name); }
    });')" || die "could not read the $TARGET secret list; $name left unchanged"
  if printf '%s\n' "$names" | grep -qx "$name"; then
    echo "$name already set"
  else
    echo "$name not set: making it once (never printed)"
    openssl rand -base64 48 | tr -d '\n' | wrangler secret put "$name" "$@"
  fi
}

# The commit being built. Workers Builds sets WORKERS_CI_COMMIT_SHA; outside it, fall back to git.
commit_sha() {
  local sha="${WORKERS_CI_COMMIT_SHA:-}"
  [ -n "$sha" ] || sha="$(git -C "$APP_DIR" rev-parse HEAD 2>/dev/null || true)"
  echo "$sha" | grep -Eq '^[0-9a-f]{40}$' || die "cannot tell which commit is being built (WORKERS_CI_COMMIT_SHA is '${WORKERS_CI_COMMIT_SHA:-}')"
  echo "$sha"
}

# Production only ships commits that are on main. The build checkout may be shallow, so fetch main first. If main
# cannot be fetched at all the check is skipped with a warning (the release runbook starts builds from a main sha).
check_on_main() {
  local sha="$1"
  if git -C "$APP_DIR" fetch --no-tags --quiet origin main 2>/dev/null; then
    git -C "$APP_DIR" merge-base --is-ancestor "$sha" FETCH_HEAD || die "$sha is not on main"
    echo "commit $sha is on main"
  else
    echo "WARNING: could not fetch origin/main to confirm $sha is on main"
  fi
}

# The target's names and addresses. Staging's come from its own config, checked by check-staging.mjs.
set_target() {
  TARGET="$1"
  case "$TARGET" in
    production)
      DATA_ENV=(--env production); MEDIA_ENV=(--env production); PAGES_PROJECT=ifc-community-prod
      DATA_URL=https://api.theindiefilmcollective.org; MEDIA_URL=https://media.theindiefilmcollective.org
      OAUTH_PROVIDERS=google,facebook; SITE_ENV=live
      OTHER_HOSTS='//api-staging\.theindiefilmcollective\.org|//media-staging\.theindiefilmcollective\.org' ;;
    staging)
      DATA_ENV=(--env staging); MEDIA_ENV=(); PAGES_PROJECT=ifc-staging
      DATA_URL=https://api-staging.theindiefilmcollective.org; MEDIA_URL=https://media-staging.theindiefilmcollective.org
      OAUTH_PROVIDERS=''; SITE_ENV=staging
      OTHER_HOSTS='//api\.theindiefilmcollective\.org|//media\.theindiefilmcollective\.org' ;;
    *) die "unknown target $TARGET" ;;
  esac
}

# Staging only: refuse a staging config that names anything of production or could send (check-staging.mjs).
check_isolation() {
  [ "$TARGET" = staging ] || return 0
  step "Staging isolation check"
  node "$APP_DIR/scripts/release/check-staging.mjs"
}

data_check() {
  local sha; sha="$(commit_sha)"
  step "Commit $sha"
  check_on_main "$sha"
  check_isolation
  if [ "$TARGET" = production ]; then
    step "Refuse while the production database id is the placeholder"
    if grep -q '"database_name": "ifc-community-prod", "database_id": "00000000-0000-0000-0000-000000000000"' "$DATA_DIR/wrangler.jsonc"; then
      die "ifc-community-prod database_id is still the placeholder"
    fi
  fi
  step "Data Worker install and tests (local runtime, local D1 only)"
  cd "$DATA_DIR"
  npm ci --no-audit --no-fund
  # The same files as `npm test`, two at a time: Node runs them one at a time on a 2-vCPU machine (cores - 1), and two
  # at a time cut a measured 2-core run from 947 s to 750 s.
  local files=()
  read -ra files <<< "$(node -e 'process.stdout.write(require("./package.json").scripts.test.replace(/^node --test /, ""))')"
  [ "${#files[@]}" -gt 0 ] || die "no data Worker test files found in package.json"
  node --test --test-concurrency="${DATA_TEST_CONCURRENCY:-2}" "${files[@]}"
}

data_deploy() {
  check_isolation
  cd "$DATA_DIR"
  step "Deploy the $TARGET data Worker (no migrations; crons as wrangler.jsonc declares them)"
  wrangler deploy "${DATA_ENV[@]}"
  step "Make the $TARGET sign-in secret once (never printed)"
  ensure_secret AUTH_SECRET "${DATA_ENV[@]}"
}

app_check() {
  local sha; sha="$(commit_sha)"
  step "Commit $sha"
  check_on_main "$sha"
  check_isolation
  cd "$APP_DIR"
  step "App install"
  pnpm install --frozen-lockfile
  step "Types"
  pnpm typecheck
  step "App tests"
  pnpm test
  step "Build the app with the $TARGET settings"
  # Deliberately unset: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_FUNCTIONS_BACKEND, VITE_FUNCTIONS_URL,
  # VITE_FUNCTIONS_ON_CLOUDFLARE, VITE_PRESENCE_BACKEND, VITE_PRESENCE_URL, VITE_STRIPE_WEBHOOK_BACKEND.
  env -u VITE_SUPABASE_URL -u VITE_SUPABASE_ANON_KEY \
    VITE_BACKEND=cloudflare \
    VITE_DATA_URL="$DATA_URL" \
    VITE_MEDIA_BACKEND=r2 \
    VITE_MEDIA_URL="$MEDIA_URL" \
    VITE_OAUTH_PROVIDERS="$OAUTH_PROVIDERS" \
    VITE_SITE_ENV="$SITE_ENV" \
    pnpm build
  # No Supabase project host may be in the bundle (placeholder help text "<your-project>.supabase.co" is allowed).
  if grep -rhoE 'https://[a-z0-9]{20}\.supabase\.co' dist | grep -q .; then
    die "the $TARGET bundle names a Supabase project"
  fi
  echo "bundle has no Supabase project host"
  # The other environment's API and media must not be in this bundle (staging never calls production, and back).
  if grep -rhoE "https:($OTHER_HOSTS)" dist | grep -q .; then
    die "the $TARGET bundle names the other environment's API or media address"
  fi
  echo "bundle names only the $TARGET API and media"
}

app_deploy() {
  local sha; sha="$(commit_sha)"
  [ -f "$APP_DIR/dist/index.html" ] || die "dist/index.html is missing: the build command did not produce the app"
  check_isolation
  cd "$MEDIA_DIR"
  step "Deploy the $TARGET media Worker"
  wrangler deploy "${MEDIA_ENV[@]}"
  step "Make the $TARGET media signing key once (never printed)"
  ensure_secret MEDIA_SIGNING_KEY "${MEDIA_ENV[@]}"
  cd "$APP_DIR"
  step "Deploy the app to Pages ($PAGES_PROJECT, branch main)"
  wrangler pages deploy dist --project-name "$PAGES_PROJECT" --branch main --commit-hash "$sha" --commit-dirty=false
}

case "${1:-}" in
  data-check) set_target production; data_check ;;
  data-deploy) set_target production; data_deploy ;;
  app-check) set_target production; app_check ;;
  app-deploy) set_target production; app_deploy ;;
  data-check-staging) set_target staging; data_check ;;
  data-deploy-staging) set_target staging; data_deploy ;;
  app-check-staging) set_target staging; app_check ;;
  app-deploy-staging) set_target staging; app_deploy ;;
  *) die "usage: cf-build.sh data-check|data-deploy|app-check|app-deploy (production) or the same with -staging" ;;
esac
