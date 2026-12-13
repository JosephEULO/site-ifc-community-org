#!/usr/bin/env bash
# Production release steps run by Cloudflare Workers Builds (free build minutes) instead of GitHub Actions.
# See RELEASE.md next to this file for the build settings and the runbook.
#
#   cf-build.sh data-check    tests for ifc-data-prod          (Workers Build of ifc-data-prod, build command)
#   cf-build.sh data-deploy   deploy ifc-data-prod             (Workers Build of ifc-data-prod, deploy command)
#   cf-build.sh app-check     app types, tests, prod build     (Workers Build of ifc-media-prod, build command)
#   cf-build.sh app-deploy    deploy ifc-media-prod and Pages  (Workers Build of ifc-media-prod, deploy command)
#
# Both builds use root directory community-app. Workers Builds runs the deploy command only if the build command
# succeeded, so a failed test never deploys. There is NO database migration anywhere in this script: migrations are
# applied by hand. Output is step names and tool output only; no secret is printed.
set -euo pipefail

WRANGLER_VERSION=4.165.0
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)" # community-app
DATA_DIR="$APP_DIR/cloudflare/data"
MEDIA_DIR="$APP_DIR/cloudflare/media"
PAGES_PROJECT=ifc-community-prod
wrangler() { npx --yes "wrangler@$WRANGLER_VERSION" "$@"; }
step() { printf '\n== %s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# Make a production Worker secret only if it does not exist yet. Run from the Worker's directory.
# The listing must succeed and parse as a JSON array of secrets before anything is written: a failed or unreadable
# listing (bad token, missing permission, API error) must never be read as "missing", because putting a new value
# would replace the live one (AUTH_SECRET signs every member out; MEDIA_SIGNING_KEY breaks every signed media link).
ensure_secret() {
  local name="$1" list names
  list="$(wrangler secret list --env production --format json)" || die "could not list the production secrets; $name left unchanged"
  names="$(printf '%s' "$list" | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const a = JSON.parse(s); if (!Array.isArray(a)) throw new Error("not a list");
      for (const x of a) { if (!x || typeof x.name !== "string") throw new Error("bad entry"); console.log(x.name); }
    });')" || die "could not read the production secret list; $name left unchanged"
  if printf '%s\n' "$names" | grep -qx "$name"; then
    echo "$name already set"
  else
    echo "$name not set: making it once (never printed)"
    openssl rand -base64 48 | tr -d '\n' | wrangler secret put "$name" --env production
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

data_check() {
  local sha; sha="$(commit_sha)"
  step "Commit $sha"
  check_on_main "$sha"
  step "Refuse while the production database id is the placeholder"
  if grep -q '"database_name": "ifc-community-prod", "database_id": "00000000-0000-0000-0000-000000000000"' "$DATA_DIR/wrangler.jsonc"; then
    die "ifc-community-prod database_id is still the placeholder"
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
  cd "$DATA_DIR"
  step "Deploy ifc-data-prod (no migrations; crons as wrangler.jsonc declares them)"
  wrangler deploy --env production
  step "Make the production sign-in secret once (never printed)"
  ensure_secret AUTH_SECRET
}

app_check() {
  local sha; sha="$(commit_sha)"
  step "Commit $sha"
  check_on_main "$sha"
  cd "$APP_DIR"
  step "App install"
  pnpm install --frozen-lockfile
  step "Types"
  pnpm typecheck
  step "App tests"
  pnpm test
  step "Build the app with the production settings"
  # Deliberately unset: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_FUNCTIONS_BACKEND, VITE_FUNCTIONS_URL,
  # VITE_FUNCTIONS_ON_CLOUDFLARE, VITE_PRESENCE_BACKEND, VITE_PRESENCE_URL, VITE_STRIPE_WEBHOOK_BACKEND.
  env -u VITE_SUPABASE_URL -u VITE_SUPABASE_ANON_KEY \
    VITE_BACKEND=cloudflare \
    VITE_DATA_URL=https://api.theindiefilmcollective.org \
    VITE_MEDIA_BACKEND=r2 \
    VITE_MEDIA_URL=https://media.theindiefilmcollective.org \
    VITE_OAUTH_PROVIDERS=google,facebook \
    VITE_SITE_ENV=live \
    pnpm build
  # No Supabase project host may be in the bundle (placeholder help text "<your-project>.supabase.co" is allowed).
  if grep -rhoE 'https://[a-z0-9]{20}\.supabase\.co' dist | grep -q .; then
    die "the production bundle names a Supabase project"
  fi
  echo "bundle has no Supabase project host"
}

app_deploy() {
  local sha; sha="$(commit_sha)"
  [ -f "$APP_DIR/dist/index.html" ] || die "dist/index.html is missing: the build command did not produce the app"
  cd "$MEDIA_DIR"
  step "Deploy ifc-media-prod"
  wrangler deploy --env production
  step "Make the media signing key once (never printed)"
  ensure_secret MEDIA_SIGNING_KEY
  cd "$APP_DIR"
  step "Deploy the app to Pages ($PAGES_PROJECT, branch main)"
  wrangler pages deploy dist --project-name "$PAGES_PROJECT" --branch main --commit-hash "$sha" --commit-dirty=false
}

case "${1:-}" in
  data-check) data_check ;;
  data-deploy) data_deploy ;;
  app-check) app_check ;;
  app-deploy) app_deploy ;;
  *) die "usage: cf-build.sh data-check|data-deploy|app-check|app-deploy" ;;
esac
