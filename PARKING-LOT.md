# Parking lot template

Purpose: capture deferred questions, ideas, decisions and nonblocking tasks without interrupting approved work.

Read during planning and handoff; append when deferring an item. Record ID, timestamp with timezone, agent/platform, description, reason deferred, related task, revisit trigger, owner and status (Parked / Under Review / Promoted / Closed). Preserve history with dated updates. Active blockers belong in ERROR-LOG.md or BUILD-PLAN.md; do not hide them here. Feature proposals belong in FEATURE-WISHLIST.md. Owner approval and an official BUILD-PLAN.md task are required before implementation. Cross-link promoted items; never silently delete history.

Example (illustrative only): PARK-001 | [timestamp] | [agent] | revisit hosting options after pilot | Parked | trigger: pilot complete.

## Project entries
No entries yet.
- [2026-12-19T16:11:40+00:00 | Claude Code (cloud) | claude-code-ops | model not recorded | OPS-010 follow-ups, not authorized] (1) community-app/scripts/backup/backup.sh (older backup, not run by these workflows) has the same `aws s3 ls` + --only-show-errors bug in its prune pipe. (2) d1-restore-rehearsal.sh keeps --only-show-errors on cp only (valid today); its test fake still strips the flag for every command. (3) Pin the aws CLI version if a runner image change ever breaks it.
