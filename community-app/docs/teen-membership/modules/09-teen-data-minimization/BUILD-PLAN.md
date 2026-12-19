# Minimum data, no ads

**Status:** planned, not built. **Size:** S. **Build phase:** 2 Safe by default. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `teen_data_minimization`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | admin |
| Depends on modules | 01 |
| Existing modules touched | `senders.js`, `outreach.js`, `guides.js`, `stats.js`, billing and Collective+ (PR #97) |

## Why
No ads, no data selling, no marketing tracking, and only the data we need.

## Reuse what's already built
- Newsletters and senders (`senders.js`), outreach (`outreach.js`), AI guides (`guides.js`), stats (`stats.js`)

## What to build
- Teens excluded from newsletters, outreach, marketing email, promotions and sponsored placements.
- AI guides never message, email or nudge teens; guide sends refuse teen recipients.
- No third-party tracking or analytics identifiers for teens; product stats count teens only as numbers.
- Collective+: teens may hold options and reward months like adults (owner decision); any purchase for a teen is started and agreed to by the guardian, never the teen. Nothing is sold to a teen until LEGAL-REVIEW F5 is answered.
- Data list documented in the teen privacy notice; nothing beyond it collected (checked by a test of the teen profile shape).

## Data
- None new

## Routes (data service)
- Existing send and stats routes filter teens

## Screens
- None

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
- Product analytics allowed as counts? AI translation allowed? (LEGAL-REVIEW E4, E5)
