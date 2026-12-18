# Safe events

**Status:** planned, not built. **Size:** M. **Build phase:** 2 Safe by default. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `teen_event_safety`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | community |
| Depends on modules | 01 |
| Existing modules touched | `events.js`, `chapterMeetups.js`, RSVP and reminders |

## Why
Teens can join online events, and in-person events only with a parent or approved adult. Never events with alcohol.

## Reuse what's already built
- `modules/events.js` (the `online` field already exists), `chapterMeetups.js`

## What to build
- Events get `audience` (`adults`, `all_ages`, `teens`; default `adults`) and `has_alcohol` (default unknown = treated as yes for teens).
- Teens see online events marked all_ages or teens, and in-person events marked teen-safe (`all_ages`/`teens` and `has_alcohol = 0`).
- In-person RSVP by a teen needs the guardian to confirm they or a named approved adult will attend (consent email via outbox, needs legal review F3).
- Organizers can't mark an event teen-safe and has_alcohol at once; changing an event to has_alcohol cancels teen RSVPs with a notice.
- Chapter meetups default to adults only.

## Data
- `events.audience`, `events.has_alcohol` (new columns, defaults keep today's events adult-only)
- `event_guardian_confirmations` (new): event_id, teen_profile_id, guardian confirmation, approved_adult_name, confirmed_at

## Routes (data service)
- Existing event routes filtered for teens; `POST /events/:id/guardian-confirm/:token` (public, rate limited)

## Screens
- Event form: audience and alcohol fields (shown only while the switch is on)
- Teen RSVP: "Ask your parent"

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
- What proof of an approved adult is needed? (LEGAL-REVIEW F3)
