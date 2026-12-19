# Age at the door

**Status:** planned, not built. **Size:** S. **Build phase:** 1 The door. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `teen_age_gate`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | you |
| Depends on modules | 01, 04 |
| Existing modules touched | `auth/accounts.js`, Join page, `inviteFrontSignup.js` (PR #98), `newAccountStatements` (Lounge) |

## Why
A checkbox isn't an age check. Asking for the date of birth lets us refuse under-13s without keeping anything, and send 13-17s to guardian consent.

## Reuse what's already built
- The Join page and `signInProven(..., mayCreate)` in `auth/accounts.js`, which is already the only place accounts are made
- Invite-only join (PR #98): the age gate runs first, the invite check second
- `takeRequest` rate limits (already keyed by a hash, not the address)

## What to build
- Join asks date of birth (three fields, not a checkbox) and place (country, and US state) before the Terms box.
- Under 13: "You need to be 13 or older to join." Nothing is written: no account, no identity, no outbox row, no audit line with the date. The request is answered before any database write.
- Place set to blocked or not yet reviewed in module 04: "We can't offer teen accounts where you live yet." Nothing written.
- 18 or older: the adult flow exactly as today.
- 13-17: account created with `age_band = teen_pending`, locked (only the "waiting for your parent" page and Sign out), and handed to module 03. Not added to the Lounge (`newAccountStatements` skips the Lounge row for teens).
- Google, Facebook and Apple sign-ups go through the same date-of-birth step before the account is made.
- Website request card (`inviteFrontSignup.js`): when `invite_only_join` and this switch are both on, the card asks the same two questions.

## Data
- Writes `member_age` for 13+ only
- Nothing for under 13 or blocked places

## Routes (data service)
- `POST /auth/join/age` (public, rate limited): returns `adult`, `teen`, `under_13` or `place_blocked`; writes nothing
- Existing join routes read its signed short-lived answer so the date can't be changed between steps

## Screens
- Join › date of birth and place
- Locked "Waiting for your parent or guardian" page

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
- Existing members are not asked (owner decision): only accounts created after the switch goes on
- Stop retries with a different date? (LEGAL-REVIEW A3)
