# Place rules

**Status:** planned, not built. **Size:** S. **Build phase:** 0 Foundation. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `teen_jurisdiction_rules`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | admin |
| Depends on modules | 01 |
| Existing modules touched | Admin settings pattern, `taxonomy/places` |

## Why
Minor-online laws differ by US state and by country and change in court. The code must not decide them; a lawyer fills in settings, and the code obeys the settings.

## Reuse what's already built
- The settings-table pattern used by `guide_settings` and `chapterRoles` (single source, validated on save, audited)
- `taxonomy/places` for country and region codes

## What to build
- `teen_place_rules`: one row per country, or country plus US state. Fields: `allow_teens` (allow / allow_with_steps / block), `min_age` (default 13), `guardian_consent_until_age` (default 18), `extra_steps` (text for the lawyer's steps), `review_status` (needs_legal_review / reviewed), `reviewed_by`, `reviewed_at`, `review_by`, `note`.
- Default for any place with no row, or a row not Reviewed: **blocked**. Seed rows are all needs_legal_review.
- Super Admin editor: each change audited with before and after; a passed `review_by` date shows a warning.
- Module 02 reads `min_age` and `allow_teens`; module 03 reads `guardian_consent_until_age`. No age number appears anywhere else in code.

## Data
- `teen_place_rules` (new)

## Routes (data service)
- `GET /admin/teen/places`, `PUT /admin/teen/places/:code` (Super Admin, audited)
- Internal read for 02 and 03

## Screens
- Admin › Teen membership › Place rules (with the "needs legal review" badge on every unreviewed row)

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
- Which places to seed first (LEGAL-REVIEW C, D)
