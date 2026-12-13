#!/usr/bin/env bash
# Raises or clears the "Nightly D1 backup is stale" GitHub issue (DEV-OPS-006), after backup-freshness.sh.
# Run by .github/workflows/backup-freshness.yml with the workflow's own GITHUB_TOKEN (issues: write); `gh` reads it.
#
#   STATUS=stale: opens the issue with the report, or comments on the one already open (one issue, not one a day).
#   STATUS=ok:    comments and closes the issue if one is open; otherwise does nothing.
# The report holds ages and counts only.
#
# Settings (environment): GH_REPO (owner/name), STATUS (ok|stale), REPORT_FILE, RUN_URL (link to this run).
set -euo pipefail
: "${GH_REPO:?Set GH_REPO}" "${STATUS:?Set STATUS}" "${REPORT_FILE:?Set REPORT_FILE}"
[[ "$STATUS" =~ ^(ok|stale)$ ]] || { echo "STATUS must be ok or stale" >&2; exit 2; }
readonly TITLE="Nightly D1 backup is stale"

existing="$(gh api "repos/$GH_REPO/issues?state=open&per_page=100" --jq "[.[] | select(.title == \"$TITLE\" and (.pull_request | not)) | .number] | first // empty")"
report="$(cat "$REPORT_FILE" 2>/dev/null || echo "(no report)")"
fence='```'
lead="The newest copy of at least one D1 database in R2 is older than the limit, incomplete or missing."
body="$(printf '%s\n\n%s\n%s\n%s\n\nRun: %s\n' "$lead" "$fence" "$report" "$fence" "${RUN_URL:-}")"

if [ "$STATUS" = stale ]; then
  if [ -n "$existing" ]; then
    gh api "repos/$GH_REPO/issues/$existing/comments" -f body="$(printf '%s' "$body" | sed '1s/.*/Still stale./')" > /dev/null
    echo "Commented on #$existing"
  else
    n="$(gh api "repos/$GH_REPO/issues" -f title="$TITLE" -f body="$body" --jq .number)"
    echo "Opened #$n"
  fi
elif [ -n "$existing" ]; then
  gh api "repos/$GH_REPO/issues/$existing/comments" -f body="$(printf '%s' "$body" | sed '1s/.*/Fresh again; closing./')" > /dev/null
  gh api -X PATCH "repos/$GH_REPO/issues/$existing" -f state=closed > /dev/null
  echo "Closed #$existing"
else
  echo "Nothing to do"
fi
