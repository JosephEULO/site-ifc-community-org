# Private teen profiles

**Status:** planned, not built. **Size:** M. **Build phase:** 2 Safe by default. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `teen_profile_privacy`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | you |
| Depends on modules | 01 |
| Existing modules touched | `profiles.js`, `members.js`, `people.js`, `community.js`, `frontSite.js`, `media.js`, onboarding (PR #90) |

## Why
Strangers shouldn't be able to find a teen. Teen profiles are hidden from search and show no city, birthday or contact details.

## Reuse what's already built
- `profile_visible_to` and `show_location` settings in `members.js`
- Profile read paths in `profiles.js`, `members.js`, `people.js`, Discover in `community.js`
- Front site (`frontSite.js`): public pages

## What to build
- Teen profiles never appear in Members search, Discover, suggestions, "people you may know", leaderboards seen by adults, or the public front site.
- Teen profiles visible only to teens, vetted mentors in shared teen spaces, and staff.
- Fields removed for teens: city (place shows country, or state at most), birthday, email, phone, website and social links, availability, rates. Profile setup (and PR #90's required profile) skips them for teens.
- Teen settings forced: `profile_visible_to = members`, `show_location = 0`, `show_online = 0`; the teen can't change them.
- Photos: teen uploads are members-only URLs (no public media links).

## Data
- None new; forced settings written at unlock

## Routes (data service)
- Existing profile and search routes filter teens for adults

## Screens
- Teen profile editor without the hidden fields
- "This member's profile is private" for adults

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
- Show state, or country only? (LEGAL-REVIEW D2, E2)
