#!/usr/bin/env bash
# Builds a fresh test database: the Supabase stand-in, then every migration in order.
# Usage: DATABASE_URL=postgresql://postgres@127.0.0.1:5432 supabase/tests/apply.sh [dbname]
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
base="${DATABASE_URL:?Set DATABASE_URL to a server URL without a database name}"
db="${1:-ifc_test}"
psql "$base/postgres" -v ON_ERROR_STOP=1 -qc "drop database if exists $db with (force)" -c "create database $db"
psql "$base/$db" -v ON_ERROR_STOP=1 -q -f "$here/tests/auth-shim.sql"
for f in "$here"/migrations/*.sql; do psql "$base/$db" -v ON_ERROR_STOP=1 -q -f "$f"; done
echo "Applied $(ls "$here"/migrations/*.sql | wc -l) migrations to $db"
