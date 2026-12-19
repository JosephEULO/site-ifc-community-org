# Turning 18

**Status:** planned, not built. **Size:** S. **Build phase:** 5 Growing up. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `teen_turns_18`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | you |
| Depends on modules | 01, 03 |
| Existing modules touched | `cloudflare/scheduler`, agreement gate (PR #89), spaces membership |

## Why
On their 18th birthday a teen becomes eligible for full membership, and they agree to the adult Terms themselves.

## Reuse what's already built
- The scheduler worker (`cloudflare/scheduler`) daily jobs
- The agreement-gate pattern (PR #89) for "read, tick, agree, version"

## What to build
- Daily job: teens whose 18th birthday (per module 04's age of majority for their place) is today move to `teen_aging_out`.
- Next sign-in: "You're 18. Read and agree to the IFC Terms and Privacy Policy to become a full member." They tick and agree themselves; the record notes the terms version and time.
- On agreeing: band becomes `adult`; teen limits lift; teen-only spaces removed (they can say goodbye first); guardian consent record closed (kept per retention). Profile stays private until they choose otherwise.
- Until they agree: they stay with teen limits.
- Guardian: no notice by default (needs legal review).

## Data
- `adult_terms_agreements` (new) or a row in the existing agreement table if PR #89 lands one

## Routes (data service)
- `GET /teen/coming-of-age`, `POST /teen/coming-of-age/agree`

## Screens
- "Welcome to full membership" agreement page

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
- Age of majority by place (LEGAL-REVIEW A5)
- Tell the guardian?
