#!/usr/bin/env bash
# Switch rehearsal, end to end: starts the real data service (Miniflare, fresh D1, all migrations, seeded community),
# runs the app's rehearsal journeys against it with VITE_BACKEND=cloudflare and real fetch, then builds the app in
# Cloudflare mode into a scratch folder. Nothing is written into either repo.
#
#   rehearsal/run-rehearsal.sh [path/to/community-app]
# Env: REHEARSAL_PORT (8799), REHEARSAL_OUT (a temp folder for the seed, logs and the build), SKIP_BUILD=1,
#      REHEARSAL_SERVE_ARGS=--no-module-rows (a fresh D1 with no module switch rows, to see the defaults mismatch).
set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
APP="${1:-/home/claude/maple-indie-film-lab-indie-film-collective-/community-app}"
PORT="${REHEARSAL_PORT:-8799}"
OUT="${REHEARSAL_OUT:-$(mktemp -d)}"
mkdir -p "$OUT"
SEED="$OUT/seed.json"

cd "$HERE"
node rehearsal/serve.mjs --port "$PORT" --seed-out "$SEED" ${REHEARSAL_SERVE_ARGS:-} > "$OUT/serve.log" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null; wait $SERVER 2>/dev/null' EXIT
for _ in $(seq 1 120); do
  grep -q '^READY ' "$OUT/serve.log" && break
  kill -0 $SERVER 2>/dev/null || { echo "data service stopped while seeding:"; cat "$OUT/serve.log"; exit 1; }
  sleep 0.5
done
grep -q '^READY ' "$OUT/serve.log" || { echo "data service never became ready"; cat "$OUT/serve.log"; exit 1; }
URL="$(sed -n 's/^READY //p' "$OUT/serve.log")"
echo "data service: $URL (seed: $SEED)"

cd "$APP"
REHEARSAL_SEED="$SEED" VITE_BACKEND=cloudflare VITE_DATA_URL="$URL" npx vitest run --project app src/rehearsal/switchRehearsal.test.ts 2>&1 | tee "$OUT/vitest.log"
TESTS=${PIPESTATUS[0]}
echo "who's online (presence Durable Object), in plain Node"
REHEARSAL_SEED="$SEED" VITE_DATA_URL="$URL" npx vitest run --config src/rehearsal/vitest.rehearsal.config.ts 2>&1 | tee "$OUT/presence.log"
PRESENCE=${PIPESTATUS[0]}

BUILD=0
if [ "${SKIP_BUILD:-}" != "1" ]; then
  echo "building the app in Cloudflare mode into $OUT/dist"
  VITE_BACKEND=cloudflare VITE_DATA_URL="$URL" npx vite build --outDir "$OUT/dist" --emptyOutDir 2>&1 | tail -n 25 | tee "$OUT/build.log"
  BUILD=${PIPESTATUS[0]}
fi
echo "rehearsal: journeys exit $TESTS, presence exit $PRESENCE, build exit $BUILD (logs in $OUT)"
exit $(( TESTS != 0 || PRESENCE != 0 || BUILD != 0 ))
