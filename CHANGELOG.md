# Changelog template
Created/updated: 2026-12-05 | ChatGPT | GPT-6.2 | initial draft

## Unreleased
- [timestamp | platform | agent | task ID | change]
- [2026-12-18T14:54:15-05:00 | Claude Code (cloud) | Claude | FRONT-DOOR-002 | Proposed] Super Admin request cards (front_door_v2): proof of agreement with date and time, policies read, place by name, other roles, pronouns, and an avatar on every card (member picture, card photo or initials). New switch email_tracking (off): one envelope per sign-up email (0-7, A-C) coloured by Brevo's report, with a panel of sent, delivered, opened and clicked times.
- [2026-12-18T19:01:00-05:00 | Claude Code (cloud) | Claude | AUD-001 | Proposed] Auditions under Casting calls brought up to date: five switches (opening window, rules and sides, fair-play card, self-tapes, review room) plus new My auditions (audition_tracker), all off. Self-tapes are links to YouTube, Vimeo, Google Drive or Dropbox, shown as plain links, never embedded. Migration 0080_casting_auditions.sql (was 0052 on the old branch).

## Releases
Record version, date, features, fixes, migration notes and verified release reference.

## Operating instructions
Read before release or change documentation. Record user-visible or operational changes under Unreleased as proposed until merged; distinguish proposed from delivered. On confirmed release record version/date, verified commit or release link, features, fixes, removals, security and migration notes. Do not duplicate detailed work diary or claim deployment without confirmation. Preserve release history and append corrections.
Example (illustrative): Unreleased — Proposed: searchable directory (P2-004; pending verification). After confirmed release move to actual version with evidence.
