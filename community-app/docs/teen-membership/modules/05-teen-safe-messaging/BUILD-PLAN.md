# Safe messaging

**Status:** planned, not built. **Size:** M. **Build phase:** 2 Safe by default. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `teen_safe_messaging`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | community |
| Depends on modules | 01 |
| Existing modules touched | `modules/chat.js`, mentions in `posts.js`, Lounge, `guides.js` (no guide DMs to teens) |

## Why
No private messages between adults and teens, in either direction. Teens talk to teens, or in public moderated spaces.

## Reuse what's already built
- `canMessageMember`, `sendDirectMessage`, `messageRecipients` in `modules/chat.js`
- `who_can_message` in `account_settings` and blocks
- `/chat-reports` for reporting a message

## What to build
- `canMessageMember` asks `teenPolicy`: adult→teen and teen→adult refused (`403 teen_dm_blocked`), including staff accounts, AI guides and demo people. Teen→teen allowed under the teen's own `who_can_message`, which can't be set to everyone.
- Existing conversations: if an account becomes a teen (or an adult is found to be messaging one), the thread is closed to new messages.
- Recipients list and member pickers hide teens from adults and adults from teens.
- Mentions and tags: adults can't tag teens; teens can tag teens.
- Lounge: teens are not in the adult Lounge; they get the teen lounge in module 10.
- Group threads and Rooms chat: a room with any adult who isn't vetted staff/mentor refuses teen members (module 10 owns teen rooms).

## Data
- None new

## Routes (data service)
- No new routes; existing chat routes change only for teen-band accounts

## Screens
- "You can't message this member" on adult and teen profiles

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
- Any exception at all for vetted mentors? (LEGAL-REVIEW F1; plan says none)
