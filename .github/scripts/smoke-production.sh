#!/usr/bin/env bash
# Read-only smoke test of PRODUCTION. Run by .github/workflows/smoke-production.yml (manual only). Sends no secrets and
# no credentials, and never signs in.
#
# MODE=live (default, after cutover 2026-12-12): /maintenance must say read_only:false; /auth/options must answer 200
# with the sign-in options; one anonymous request to a member-only write route (POST /auth/passkeys/add/start) must
# answer 401 sign_in_needed, refused before any handler runs; no other write is sent. CORS, media root, the bundle on
# community. and staging /health are checked as in locked mode.
#
# MODE=locked (DEV-PROD-001 Phase 1, MAINTENANCE_MODE=on), the checks below:
# Every request is a read, except two kinds that are only sent once GET /maintenance has said {"read_only": true}:
#   - POST /auth/email/start with a malformed JSON body naming the reserved address smoke@example.invalid, and
#   - GET /auth/{google,facebook,apple}/start (they are WRITING_GETS in cloudflare/data/src/maintenance.js).
# In cloudflare/data/src/index.js the write-pause answers 503 read_only_maintenance right after the route is matched,
# before the session is read and before any handler runs, so neither can send an email or store anything. Even if it
# did reach the handler, the body is not valid JSON (400 bad_json) and .invalid addresses are never sent a code.
#
# EXPECT_DATA=1 (workflow input expect_data) is for after the member data import: until then production's D1 is empty
# (no tables), so routes that read it, such as /auth/options, answer 500; with EXPECT_DATA unset that 500 is a WARN.
#
# Prints a PASS/FAIL table to $GITHUB_STEP_SUMMARY and exits 1 if any check FAILs. A check that could not be verified
# (e.g. a host still behind Cloudflare Access, as deploy-production.yml tolerates) is SKIP/WARN, never PASS.
set -uo pipefail

# The SMOKE_* overrides exist only for testing this script against a local mock; the workflow never sets them.
API=${SMOKE_API:-https://api.theindiefilmcollective.org}
MEDIA=${SMOKE_MEDIA:-https://media.theindiefilmcollective.org}
MODE=${MODE:-live}
case "$MODE" in locked|live) ;; *) echo "::error::MODE must be locked or live, not '$MODE'"; exit 1 ;; esac
if [ "$MODE" = live ]; then PAGES=${SMOKE_PAGES:-https://community.theindiefilmcollective.org}
else PAGES=${SMOKE_PAGES:-https://ifc-community-prod.pages.dev}; fi
STAGING_API=${SMOKE_STAGING_API:-https://api-staging.theindiefilmcollective.org}
# The hosts the production bundle must name (fixed: these never follow the SMOKE_* overrides).
BUNDLE_API=https://api.theindiefilmcollective.org
BUNDLE_MEDIA=https://media.theindiefilmcollective.org
GOOD_ORIGIN=https://community.theindiefilmcollective.org
BAD_ORIGINS=(https://ifc-staging.pages.dev https://evil.example)
SMOKE_EMAIL=smoke@example.invalid
EXPECT_DATA=${EXPECT_DATA:-0}

WORK="${RUNNER_TEMP:-$(mktemp -d)}/smoke-production"
rm -rf "$WORK" && mkdir -p "$WORK/js"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/stdout}"

ROWS=()
FAILS=0
UNVERIFIED=0

# record <check> <expected> <PASS|FAIL|SKIP|WARN|INFO> <detail>. INFO is reported only and never decides the verdict.
record() {
  local check=$1 expected=$2 result=$3 detail=$4
  case "$result" in
    FAIL) FAILS=$((FAILS + 1)); echo "::error title=smoke ${check}::${detail}" ;;
    SKIP|WARN) UNVERIFIED=$((UNVERIFIED + 1)); echo "::warning title=smoke ${check}::${detail}" ;;
    INFO) echo "::notice title=smoke ${check}::${detail}" ;;
  esac
  printf '%-4s  %-34s %s\n' "$result" "$check" "$detail"
  detail=${detail//|/\\|}
  expected=${expected//|/\\|}
  ROWS+=("| $((${#ROWS[@]} + 1)) | \`${check}\` | ${expected} | **${result}** | ${detail} |")
}

# fetch <name> <method> <url> [curl args...]: never follows redirects. Sets CODE and REDIRECT; the body and headers
# are kept in $WORK/<name>.body and $WORK/<name>.headers.
CODE=000
REDIRECT=
fetch() {
  local name=$1 method=$2 url=$3 meta
  shift 3
  meta=$(curl -sS --max-time 30 -X "$method" -o "$WORK/$name.body" -D "$WORK/$name.headers" \
    -w '%{http_code} %{redirect_url}' "$@" "$url" 2>"$WORK/$name.err") || true
  [ -f "$WORK/$name.body" ] || : >"$WORK/$name.body"
  [ -f "$WORK/$name.headers" ] || : >"$WORK/$name.headers"
  CODE=${meta%% *}
  CODE=${CODE:-000}
  REDIRECT=${meta#* }
  [ "$REDIRECT" = "$meta" ] && REDIRECT=
}

# header <name> <header>: the last value of that response header, or nothing.
header() {
  grep -i "^$2:" "$WORK/$1.headers" | tail -n 1 | cut -d: -f2- | tr -d '\r' | sed 's/^ *//;s/ *$//'
}

# jqb <name> <filter>: run jq on a saved body; empty output if it is not JSON.
jqb() { jq -rc "$2" "$WORK/$1.body" 2>/dev/null || true; }

# behind_access <name>: the answer is a Cloudflare Access login redirect or page (same test as deploy-production.yml).
behind_access() {
  echo "$REDIRECT" | grep -q 'cloudflareaccess.com' || grep -qi 'cloudflareaccess' "$WORK/$1.body" 2>/dev/null
}

short() { head -c 160 "$WORK/$1.body" | tr '\n\r' '  '; }

API_BLOCKED=0
MEDIA_BLOCKED=0
MAINT_ON=0

# ---------------------------------------------------------------- 1. api /health
for attempt in 1 2 3; do
  fetch api-health GET "$API/health"
  [ "$CODE" = 200 ] && [ "$(jqb api-health '.ok')" = true ] && break
  behind_access api-health && break
  [ "$attempt" -lt 3 ] && sleep 10
done
if [ "$CODE" = 200 ] && [ "$(jqb api-health '.ok')" = true ]; then
  record api-health 'GET /health → 200 {"ok":true}' PASS "200 $(short api-health)"
elif behind_access api-health; then
  API_BLOCKED=1
  record api-health 'GET /health → 200 {"ok":true}' WARN "behind Cloudflare Access ($CODE ${REDIRECT:-no redirect}); not checked, as deploy-production.yml tolerates"
else
  record api-health 'GET /health → 200 {"ok":true}' FAIL "$CODE ${REDIRECT} $(short api-health)"
fi

api_skip() { record "$1" "$2" SKIP "not verifiable: $API is behind Cloudflare Access"; }

# ---------------------------------------------------------------- 2. api /maintenance
WANT_RO=true; [ "$MODE" = live ] && WANT_RO=false
EXP="GET /maintenance → 200 {\"read_only\":${WANT_RO}}"
if [ "$API_BLOCKED" = 1 ]; then api_skip api-maintenance "$EXP"; else
  fetch api-maint GET "$API/maintenance"
  if [ "$CODE" = 200 ] && [ "$(jqb api-maint '.read_only')" = "$WANT_RO" ]; then
    [ "$WANT_RO" = true ] && MAINT_ON=1
    record api-maintenance "$EXP" PASS "200 read_only=${WANT_RO}"
  else
    record api-maintenance "$EXP" FAIL "$CODE $(short api-maint)"
  fi
fi

# ---------------------------------------------------------------- 3. api /auth/options
# It reads the community_modules switches from D1. Before the import the database has no tables, so it answers 500.
EXP='GET /auth/options → 200 JSON (passkeys/apple reported, values not judged); 500 is WARN until EXPECT_DATA=1'
if [ "$API_BLOCKED" = 1 ]; then api_skip api-auth-options "$EXP"; else
  fetch api-options GET "$API/auth/options"
  if [ "$MODE" = live ]; then
    EXP='GET /auth/options → 200 JSON listing the sign-in options (passkeys, apple); 500 is WARN unless EXPECT_DATA=1'
    if [ "$CODE" = 200 ] && [ "$(jqb api-options 'type=="object" and has("passkeys") and has("apple")')" = true ]; then
      record api-auth-options "$EXP" PASS "200 options: $(jqb api-options 'to_entries|map("\(.key)=\(if .value then "on" else "off" end)")|join(" ")')"
    elif [ "$CODE" = 500 ] && [ "$EXPECT_DATA" != 1 ]; then
      record api-auth-options "$EXP" WARN "500 $(short api-options) (EXPECT_DATA=0)"
    else
      record api-auth-options "$EXP" FAIL "$CODE $(short api-options) (EXPECT_DATA=${EXPECT_DATA})"
    fi
  elif [ "$CODE" = 200 ] && [ "$(jqb api-options 'type')" = object ]; then
    record api-auth-options "$EXP" PASS "200 passkeys=$(jqb api-options 'if has("passkeys") then .passkeys else "missing" end') apple=$(jqb api-options 'if has("apple") then .apple else "missing" end')"
  elif [ "$CODE" = 500 ] && [ "$MAINT_ON" = 1 ] && [ "$EXPECT_DATA" != 1 ]; then
    record api-auth-options "$EXP" WARN "500 $(short api-options): expected until data import (empty DB)"
  else
    record api-auth-options "$EXP" FAIL "$CODE $(short api-options) (EXPECT_DATA=${EXPECT_DATA})"
  fi
fi

if [ "$MODE" = live ]; then
# ---------------------------------------------------------------- 4 (live). anonymous member write → 401, not 503
EXP='POST /auth/passkeys/add/start, no token → 401 sign_in_needed (not 503 read_only_maintenance)'
if [ "$API_BLOCKED" = 1 ]; then api_skip api-anon-write "$EXP"; else
  fetch api-anon POST "$API/auth/passkeys/add/start" -H 'Content-Type: application/json' --data-raw '{}'
  if [ "$CODE" = 401 ] && [ "$(jqb api-anon '.error')" = sign_in_needed ]; then
    record api-anon-write "$EXP" PASS "401 error=sign_in_needed"
  else
    record api-anon-write "$EXP" FAIL "$CODE $(short api-anon)"
  fi
fi
else
# ---------------------------------------------------------------- 4. a harmless write is refused
EXP="POST /auth/email/start (malformed body, ${SMOKE_EMAIL}) → 503 read_only_maintenance"
if [ "$API_BLOCKED" = 1 ]; then api_skip api-write-refused "$EXP"
elif [ "$MAINT_ON" != 1 ]; then
  record api-write-refused "$EXP" FAIL "not sent: /maintenance did not report read_only:true"
else
  fetch api-write POST "$API/auth/email/start" -H 'Content-Type: application/json' \
    --data-raw "{\"email\":\"${SMOKE_EMAIL}\""
  if [ "$CODE" = 503 ] && [ "$(jqb api-write '.error')" = read_only_maintenance ]; then
    record api-write-refused "$EXP" PASS "503 error=read_only_maintenance retry-after=$(header api-write retry-after)"
  else
    record api-write-refused "$EXP" FAIL "$CODE $(short api-write)"
  fi
fi

# ---------------------------------------------------------------- 5. OAuth starts are refused, no redirect
for provider in google facebook apple; do
  EXP="GET /auth/${provider}/start → 503 read_only_maintenance, no redirect"
  if [ "$API_BLOCKED" = 1 ]; then api_skip "api-${provider}-start" "$EXP"; continue; fi
  if [ "$MAINT_ON" != 1 ]; then
    record "api-${provider}-start" "$EXP" FAIL "not sent: /maintenance did not report read_only:true"; continue
  fi
  fetch "api-$provider" GET "$API/auth/${provider}/start"
  location=$(header "api-$provider" location)
  if [ "$CODE" = 503 ] && [ "$(jqb "api-$provider" '.error')" = read_only_maintenance ] && [ -z "$location" ] && [ -z "$REDIRECT" ]; then
    record "api-${provider}-start" "$EXP" PASS "503 error=read_only_maintenance, no Location"
  else
    record "api-${provider}-start" "$EXP" FAIL "$CODE location=${location:-none} $(short "api-$provider")"
  fi
done
fi

# ---------------------------------------------------------------- 6/7. CORS
# cors_check <prefix> <base> <path> <origin> <allowed:yes|no>: a preflight and a GET; both must agree with the rule.
cors_check() {
  local prefix=$1 base=$2 path=$3 origin=$4 want=$5 tag pre get exp
  tag=${origin#https://}
  if [ "$want" = yes ]; then exp="Origin ${origin}: preflight and GET answer Access-Control-Allow-Origin: ${origin}"
  else exp="Origin ${origin}: no Access-Control-Allow-Origin on preflight or GET"; fi
  fetch "$prefix-pre-$tag" OPTIONS "$base$path" -H "Origin: $origin" -H 'Access-Control-Request-Method: GET'
  local pre_code=$CODE
  pre=$(header "$prefix-pre-$tag" access-control-allow-origin)
  fetch "$prefix-get-$tag" GET "$base$path" -H "Origin: $origin"
  local get_code=$CODE
  get=$(header "$prefix-get-$tag" access-control-allow-origin)
  local detail="preflight $pre_code ACAO=${pre:-none}; GET $get_code ACAO=${get:-none}"
  if [ "$want" = yes ]; then
    if [ "$pre_code" = 204 ] && [ "$pre" = "$origin" ] && [ "$get_code" = 200 ] && [ "$get" = "$origin" ]; then
      record "$prefix-cors-$tag" "$exp" PASS "$detail"
    else record "$prefix-cors-$tag" "$exp" FAIL "$detail"; fi
  else
    if [ -z "$pre" ] && [ -z "$get" ] && [ "$pre_code" != 000 ] && [ "$get_code" != 000 ]; then
      record "$prefix-cors-$tag" "$exp" PASS "$detail"
    else record "$prefix-cors-$tag" "$exp" FAIL "$detail"; fi
  fi
}

if [ "$API_BLOCKED" = 1 ]; then
  api_skip "api-cors-${GOOD_ORIGIN#https://}" "Origin ${GOOD_ORIGIN} allowed"
  for o in "${BAD_ORIGINS[@]}"; do api_skip "api-cors-${o#https://}" "Origin ${o} refused"; done
else
  cors_check api "$API" /health "$GOOD_ORIGIN" yes
  for o in "${BAD_ORIGINS[@]}"; do cors_check api "$API" /health "$o" no; done
fi

# ---------------------------------------------------------------- 7. media
EXP='GET / → 200 {"ok":true,"service":"ifc-media","auth":"data"}'
fetch media-root GET "$MEDIA/"
if [ "$CODE" = 200 ] && [ "$(jqb media-root '[.ok,.service,.auth]|join(",")')" = 'true,ifc-media,data' ]; then
  record media-root "$EXP" PASS "200 $(short media-root)"
elif behind_access media-root; then
  MEDIA_BLOCKED=1
  record media-root "$EXP" WARN "behind Cloudflare Access ($CODE ${REDIRECT:-no redirect}); not checked"
else
  record media-root "$EXP" FAIL "$CODE ${REDIRECT} $(short media-root)"
fi

if [ "$MEDIA_BLOCKED" = 1 ]; then
  for o in "$GOOD_ORIGIN" "${BAD_ORIGINS[@]}"; do
    record "media-cors-${o#https://}" "Origin ${o}" SKIP "not verifiable: $MEDIA is behind Cloudflare Access"
  done
else
  cors_check media "$MEDIA" / "$GOOD_ORIGIN" yes
  for o in "${BAD_ORIGINS[@]}"; do cors_check media "$MEDIA" / "$o" no; done
fi

# ---------------------------------------------------------------- 8. Pages
EXP='GET / → 200 text/html with a module script'
fetch pages-index GET "$PAGES/"
ctype=$(header pages-index content-type)
main_src=$(grep -oE '<script[^>]*type="module"[^>]*src="[^"]+"' "$WORK/pages-index.body" | grep -oE 'src="[^"]+"' | head -n 1 | cut -d'"' -f2)
if [ "$CODE" = 200 ] && echo "$ctype" | grep -qi 'text/html' && [ -n "$main_src" ]; then
  record pages-html "$EXP" PASS "200 ${ctype}; main bundle ${main_src}"
else
  record pages-html "$EXP" FAIL "$CODE content-type=${ctype:-none} main=${main_src:-none}"
fi

abs_url() { case "$1" in http*) echo "$1" ;; /*) echo "${PAGES}$1" ;; *) echo "${PAGES}/$1" ;; esac; }

EXP_REQ="${BUNDLE_API} and ${BUNDLE_MEDIA} each appear in the main bundle or a chunk it loads"
EXP_FORBID='no non-production request base in any JS the app loads: (http|https|ws|wss)://api-staging. or api-dev.theindiefilmcollective.org, <x>.supabase.co, ifc-(data|media)-staging…workers.dev'
EXP_INFO='mentions of ifc-staging.pages.dev (admin help text; a site address, never a request target)'
if [ -z "$main_src" ]; then
  record pages-bundle-hosts "$EXP_REQ" FAIL "no main bundle found"
  record pages-bundle-clean "$EXP_FORBID" FAIL "no main bundle found"
else
  fetch pages-main GET "$(abs_url "$main_src")"
  # Every JS file the app can load: the main bundle, its modulepreloads, and the chunks the bundle names (static
  # imports, import() targets and Vite's preload map). Lazy chunks are where VITE_DATA_URL and the media URL end up.
  {
    echo "$main_src"
    grep -oE 'href="[^"]+\.js"' "$WORK/pages-index.body" | cut -d'"' -f2
    grep -oE 'assets/[A-Za-z0-9._-]+\.js' "$WORK/pages-main.body" | sed 's|^|/|'
    grep -oE '"\./[A-Za-z0-9._-]+\.js"' "$WORK/pages-main.body" | tr -d '"' | sed "s|^\./|$(dirname "$main_src")/|"
  } | sort -u | head -n 600 >"$WORK/js-list.txt"
  scanned=0
  fetch_errors=0
  : >"$WORK/forbidden.txt"
  : >"$WORK/mentions.txt"
  : >"$WORK/hosts-found.txt"
  while IFS= read -r src; do
    [ -n "$src" ] || continue
    out="$WORK/js/$(echo "$src" | tr '/' '_')"
    if curl -sS --max-time 30 -f -o "$out" "$(abs_url "$src")" 2>/dev/null; then
      scanned=$((scanned + 1))
      for want in "$BUNDLE_API" "$BUNDLE_MEDIA"; do
        grep -qF "$want" "$out" && echo "$want $src" >>"$WORK/hosts-found.txt"
      done
      # Request bases need a scheme. Bare words (a reserved-subdomain list holding "api-staging") are not targets.
      grep -oE '(https?|wss?)://(api-staging|api-dev)\.theindiefilmcollective\.org|(https?|wss?)://[A-Za-z0-9-]+\.supabase\.co|(https?|wss?)://ifc-(data|media)-staging[A-Za-z0-9.-]*\.workers\.dev' "$out" \
        | sed "s|^|${src}: |" >>"$WORK/forbidden.txt" || true
      n=$(grep -oF 'ifc-staging.pages.dev' "$out" | wc -l)
      [ "$n" -gt 0 ] && echo "${src}×${n}" >>"$WORK/mentions.txt"
    else
      fetch_errors=$((fetch_errors + 1))
    fi
  done <"$WORK/js-list.txt"

  missing=()
  where=()
  for want in "$BUNDLE_API" "$BUNDLE_MEDIA"; do
    first=$(grep -F "$want " "$WORK/hosts-found.txt" | head -n 1 | cut -d' ' -f2)
    if [ -n "$first" ]; then where+=("${want#https://} in ${first}"); else missing+=("$want"); fi
  done
  if [ ${#missing[@]} -eq 0 ]; then
    record pages-bundle-hosts "$EXP_REQ" PASS "$(IFS=';'; echo "${where[*]}") (${scanned} JS files)"
  else
    record pages-bundle-hosts "$EXP_REQ" FAIL "missing from all ${scanned} JS files: ${missing[*]}"
  fi

  found=$(sort -u "$WORK/forbidden.txt" | head -n 5 | tr '\n' ';')
  if [ -s "$WORK/forbidden.txt" ]; then
    record pages-bundle-clean "$EXP_FORBID" FAIL "found: ${found}"
  elif [ "$scanned" -eq 0 ] || [ "$fetch_errors" -gt 0 ]; then
    record pages-bundle-clean "$EXP_FORBID" FAIL "scanned ${scanned} JS files, ${fetch_errors} could not be fetched"
  else
    record pages-bundle-clean "$EXP_FORBID" PASS "none found in ${scanned} JS files"
  fi
  if [ -s "$WORK/mentions.txt" ]; then
    record pages-staging-mentions "$EXP_INFO" INFO "$(head -n 8 "$WORK/mentions.txt" | tr '\n' ' ')"
  else
    record pages-staging-mentions "$EXP_INFO" INFO "none"
  fi
fi

# ---------------------------------------------------------------- 9. staging is untouched (read only)
EXP='GET https://api-staging…/health → 200 {"ok":true}'
fetch staging-health GET "$STAGING_API/health"
if [ "$CODE" = 200 ] && [ "$(jqb staging-health '.ok')" = true ]; then
  record staging-health "$EXP" PASS "200 $(short staging-health)"
elif behind_access staging-health; then
  record staging-health "$EXP" SKIP "behind Cloudflare Access ($CODE); not verifiable"
else
  record staging-health "$EXP" FAIL "$CODE ${REDIRECT} $(short staging-health)"
fi

# ---------------------------------------------------------------- summary
total=${#ROWS[@]}
if [ "$FAILS" -gt 0 ]; then verdict="❌ FAIL — ${FAILS} of ${total} checks failed"
elif [ "$UNVERIFIED" -gt 0 ]; then verdict="⚠️ INCOMPLETE — no failures, but ${UNVERIFIED} of ${total} checks could not be verified"
else verdict="✅ PASS — all ${total} checks passed"; fi
{
  echo "## Production smoke test (read-only, MODE=${MODE})"
  echo
  echo "**${verdict}**"
  echo
  echo "Commit \`${GITHUB_SHA:-local}\`, $(date -u +%Y-%m-%dT%H:%M:%SZ). No secrets sent, no sign-in. Locked mode: writes only tried after /maintenance reported read_only. Live mode: one anonymous member write, refused with 401. EXPECT_DATA=${EXPECT_DATA}. INFO rows are reported only."
  echo
  echo "| # | Check | Expected | Result | Detail |"
  echo "|---|---|---|---|---|"
  printf '%s\n' "${ROWS[@]}"
} >>"$SUMMARY"
echo "$verdict"
[ "$FAILS" -eq 0 ]
