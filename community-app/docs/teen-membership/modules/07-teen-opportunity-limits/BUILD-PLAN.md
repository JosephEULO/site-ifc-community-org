# No paid work or agreements

**Status:** planned, not built. **Size:** S. **Build phase:** 2 Safe by default. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `teen_opportunity_limits`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | work |
| Depends on modules | 01 |
| Existing modules touched | `listings.js`, `projects.js`, `projectDetails.js`, services, talent directory |

## Why
Paid work, casting calls and the IFC agreements (Sweat Equity, Actor's Bill of Rights) are adult contracts. Teens can't see, apply for, post or sign them.

## Reuse what's already built
- `listings.js` (casting calls, jobs), `projects.js` and `projectDetails.js` (roles, agreements)
- `moduleGate.js` pattern for the refusal words

## What to build
- Casting calls, jobs, paid project roles and services: hidden from teens; apply and post refused (`403 teen_not_allowed`).
- Sweat Equity Agreement and Actor's Bill of Rights: teens can't be added as a party or sign; adults can't add a teen to a project that uses them.
- Talent (Actors & Crew) directory: teens never listed.
- Teen projects (school or Lab projects) allowed inside the teen space only, unpaid, no agreements.

## Data
- None new

## Routes (data service)
- Existing listing, project and agreement routes refuse teens

## Screens
- "Not available for teen members" in place of the boards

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
- Any safe exception? (LEGAL-REVIEW F4; plan says none)
