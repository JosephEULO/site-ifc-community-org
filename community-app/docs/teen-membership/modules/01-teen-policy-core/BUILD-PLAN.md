# Teen policy core

**Status:** planned, not built. **Size:** M. **Build phase:** 0 Foundation. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `teen_membership`, off by default, in both Super Admin areas |
| Level | module |
| Parent / gate | none |
| Group | you |
| Depends on modules | none |
| Existing modules touched | `actor.js`, `modules.js`, `moduleGate.js`, Admin › Modules |

## Why
Every teen rule must be decided in one place, so a forgotten check in one screen can't let an adult message a teen. This module adds the main switch, the age band on each account, and the one function every other module calls.

## Reuse what's already built
- `modules.js` (`moduleOn`, `gateOf`, `gateOpen`) and `moduleGate.js` for the switch
- `actor.js` (the signed-in actor) to carry the age band, the way it carries role and level
- `view_as` so the Super Admin can preview the site as a teen
- `audit.js` / `auditStatement` for every staff change

## What to build
- Switch `teen_membership` (module, off). While off: no teen screens, and `teenPolicy` answers "adult" for everyone, so nothing changes.
- `age_band` on each account: `adult` (default for every existing account), `teen_pending` (waiting for a guardian), `teen`, `teen_aging_out` (18, hasn't agreed to adult terms yet). Stored in `member_age`, not in `profiles`, so no profile read can leak it.
- `teenPolicy(env, actor, action, target?)` in `cloudflare/data/src/rules/teen.js`: one place that answers can-message, can-see-profile, can-apply, can-attend, can-join-space, can-be-emailed. Shared rules live in `src/core/teen/teenRules.ts` for the app, mirrored by a parity test like other twins.
- Fail closed: any teen-band account gets teen limits even if a feature switch is off. If the age band can't be read, treat the account as a teen.
- Interlock: turning `teen_membership` on is refused (`409 teen_prerequisites`) until 02-09, 11, 12 are on and module 04 has at least one place marked Reviewed. While any teen account exists, those switches refuse to turn off.
- Super Admin › Teen membership: counts only (pending, teens, aging out) and the interlock checklist.

## Data
- `member_age` (new): profile_id (PK), birth_date (restricted: never in any profile, member or search response), age_band, place_country, place_region, band_changed_at
- No change to `profiles`

## Routes (data service)
- `GET /teen/me`: my age band and what's limited (no birth date echoed)
- `GET /admin/teen/overview`: counts and interlock status (Super Admin)

## Screens
- Admin › Teen membership overview
- "View as teen" in the existing View as menu

## R-001 registration (same checklist for every teen switch)
- `adminStore` `COMMUNITY_MODULES` and `MODULES_OFF_BY_DEFAULT`
- `src/core/modules/groups.ts` and `hierarchy.ts` (a module, no parent)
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
- Store full birth date, or year and month only? (LEGAL-REVIEW E2)
