# Young Filmmakers Lab

**Status:** planned, not built. **Size:** M. **Build phase:** 4 A home. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `young_filmmakers`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | community |
| Depends on modules | 01, 05, 06, 11, 12 |
| Existing modules touched | `spaces.js`, `roomFeatures.js`, `greenRooms.js`, `challenges.js`, `roughCutEvents.js` |

## Why
Teens need a place of their own: teen-only rooms, challenges, and Rough Cuts feedback from vetted mentors.

## Reuse what's already built
- Spaces/Rooms (`spaces.js`, `roomFeatures.js`) with a new kind `teen`
- Challenges (`challenges.js`) with an audience of teens
- Rough Cuts (`roughCutEvents.js`) and its comments
- Collective+ Mentorship plan (module 06 there) for mentor profiles

## What to build
- Space kind `teen`: members are teens, vetted mentors (module 11) and staff only; every staff read audited (module 12).
- Teen lounge (replaces the adult Lounge for teens), plus rooms the team creates.
- Challenges with audience `teens`.
- Rough Cuts in the teen space: teens post; vetted mentors and teens comment; all public inside the space, never private.
- Every post and comment reportable with Report a concern (module 12).

## Data
- `spaces.kind = 'teen'` (no new table)
- `challenges.audience` (new column, default `all`)

## Routes (data service)
- Existing space, challenge and Rough Cuts routes with teen-space membership rules

## Screens
- Young Filmmakers Lab home

## R-001 registration (same checklist for every teen switch)
- `adminStore` `COMMUNITY_MODULES` and `MODULES_OFF_BY_DEFAULT`
- `src/core/modules/groups.ts` and `hierarchy.ts` (parent `teen_membership`)
- `src/locales/{en,es,fr,pt}/admin.json`
- generated `cloudflare/data/src/moduleCatalog.js` (`UPDATE_MODULE_CATALOG=1 ./node_modules/.bin/vitest run src/core/modules/catalog.sync.test.ts`)
- `welcomeModules.test.ts` `SWITCHES` list, with its gate
- a seed migration that inserts the row **off**
- `docs/modules/README.md`
- data routes declare `module` and `allow`; handlers whose switch is not in `moduleGate.js` check it themselves

## Rules this module follows (all teen modules)
- Off by default; a missing switch row reads as off. While `teen_membership` is off, nothing here is visible or reachable.
- Teen limits come from `teenPolicy` (module 01) and apply to every teen-band account whatever this switch says (fail closed). This switch only shows or hides screens.
- Every staff action goes through `auditStatement`. Admin screens show counts, not names.
- No email reaches anyone until the owner turns sending on; anything sent goes through the existing outbox.
- Hidden, trashed, deleted and hibernated members never appear; blocks are respected.
- Words in English, Spanish, French and Portuguese.
- Legal questions go to [LEGAL-REVIEW.md](../../LEGAL-REVIEW.md); nothing legal is hardcoded.

## Questions for the owner or the lawyer
- Program name: Filmmaker Incubator (owner decision), stored as a setting
- Same program as the "youth Filmmaker Incubator" in the Terms?
