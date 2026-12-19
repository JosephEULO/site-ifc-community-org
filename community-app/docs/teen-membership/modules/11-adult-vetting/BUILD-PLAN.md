# Vetted adults

**Status:** planned, not built. **Size:** S. **Build phase:** 3 People and process. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `youth_adult_vetting`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | admin |
| Depends on modules | 01 |
| Existing modules touched | Staff menu, mentor list (Collective+ 06 plan) |

## Why
Adults who work with teens must be vetted. We record the status; we don't run checks ourselves.

## Reuse what's already built
- Staff roles and the Staff menu on member cards
- Collective+ Mentorship plan's mentor list

## What to build
- `youth_vetting` per adult: background check status (none / pending / passed / failed / expired), checked_on, expires_on, provider name (text), safeguarding training status and date, approved_by.
- Only the Super Admin sets it; every change audited; no documents stored (statuses only).
- Vetted = background passed and not expired, training done and not expired. `teenPolicy` reads only this.
- Expiry: the daily job marks expired; the adult drops out of teen spaces automatically; the Super Admin sees a count of upcoming expiries.

## Data
- `youth_vetting` (new)

## Routes (data service)
- `GET /admin/teen/vetting` (counts; single record audited), `PUT /admin/teen/vetting/:profileId` (Super Admin, audited)

## Screens
- Admin › Teen membership › Vetted adults
- Staff menu: Vetting status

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
- Check type and renewal period (LEGAL-REVIEW F2)
- Provider: none at launch, status only; a provider may be connected in a later module (owner decision)
