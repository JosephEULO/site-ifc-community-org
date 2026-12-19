# Changelog template
Created/updated: 2026-12-05 | ChatGPT | GPT-6.2 | initial draft

## Unreleased
- [timestamp | platform | agent | task ID | change]
- [2026-12-18T20:12:41-05:00 | Claude Code (cloud) | Claude | PLUS-001 | Proposed] Member levels card shows Collective+ Talent & Creator at $39.99/mo (owner's list prices, shown only; nothing charged).
- [2026-12-18T19:40:10-05:00 | Claude Code (cloud) | Claude | PLUS-001 | Proposed] Membership levels carry their final names everywhere (Community, Collective+ Emerging, Collective+ Talent, Collective+ Creator, Collective+ Talent & Creator, Studio); Admin › Modules shows every level and what it opens, and lets the owner set the level of each new module. No prices or checkout.
- [2026-12-18T19:08:21-05:00 | Claude Code (cloud) | Claude | KIT-001 | Proposed] Module kit for building each new module in its own folder (community-app/modules/<id>/) with its own build files, tests and translations; `pnpm new:module`, `pnpm gen:modules`, `pnpm check:modules`; reserved migration blocks; member-level checks for modules (requireLevel / useLevel); empty Production and Learning menu groups. Nothing visible to members changes.
- [2026-12-18T14:54:15-05:00 | Claude Code (cloud) | Claude | FRONT-DOOR-002 | Proposed] Super Admin request cards (front_door_v2): proof of agreement with date and time, policies read, place by name, other roles, pronouns, and an avatar on every card (member picture, card photo or initials). New switch email_tracking (off): one envelope per sign-up email (0-7, A-C) coloured by Brevo's report, with a panel of sent, delivered, opened and clicked times.

## Releases
Record version, date, features, fixes, migration notes and verified release reference.

## Operating instructions
Read before release or change documentation. Record user-visible or operational changes under Unreleased as proposed until merged; distinguish proposed from delivered. On confirmed release record version/date, verified commit or release link, features, fixes, removals, security and migration notes. Do not duplicate detailed work diary or claim deployment without confirmation. Preserve release history and append corrections.
Example (illustrative): Unreleased — Proposed: searchable directory (P2-004; pending verification). After confirmed release move to actual version with evidence.
