#!/usr/bin/env bash
# Builds Joey's paste-in file 12 (Demo Content): the migration, then the seed. Usage: scripts/demo/build_paste_in.sh <folder>
set -euo pipefail
cd "$(dirname "$0")/../.."
out="${1:?folder}"
python3 scripts/demo/build_seed_sql.py >/dev/null
{
  cat <<'HEAD'
-- File 12 of the Phase 2 paste-ins: Demo Content (sample people, projects, Spaces, events and casting calls from Joey's mockups).
-- Run on ifc-dev first, then ifc-staging. Run it once. Nothing shows until you switch on Admin > Modules > Demo content.
-- Part 1 builds the switch and the clean-up; part 2 adds the demo itself (20 people as AI accounts, 12 Spaces, 9 projects,
-- 7 events, 2 casting calls). If Supabase warns about row-level security, choose "Run without RLS".

-- ===== Part 1: the switch =====
HEAD
  cat supabase/migrations/20261116160000_demo_content.sql
  printf '\n\n-- ===== Part 2: the demo =====\n'
  cat supabase/demo/demo-content-seed.sql
} > "$out/12-demo-content.sql"
echo "Wrote $out/12-demo-content.sql"
