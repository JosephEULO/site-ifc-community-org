# Safeguarding operations

**Status:** planned, not built. **Size:** M. **Build phase:** 3 People and process. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `safeguarding`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | admin |
| Depends on modules | 01 |
| Existing modules touched | `chat.js` reports, `support.js`, `audit.js`, `notify.js`, Help page |

## Why
A named safeguarding lead, a clear way to report a concern, a written escalation policy, and moderator access to teen spaces that is always audited.

## Reuse what's already built
- `/chat-reports` queue and Support (`support.js`) for the report flow
- `audit.js` for access logging
- Notifications (`notify.js`) for alerting the lead

## What to build
- Setting: safeguarding lead and deputy (profiles, Super Admin sets, audited). The interlock in module 01 needs both set.
- "Report a concern" on every teen-space post, comment, message and profile, and on Help: a short form; goes to the existing report queue as kind `safeguarding`, urgent, visible only to the lead, deputy and Super Admin; the lead and deputy are notified at once.
- Case notes and status (open / escalated to parent / escalated to authorities / closed) with every change audited.
- Escalation policy: a written document (`docs/teen-membership/ESCALATION-POLICY.md`, drafted by the lawyer, not by us) linked from the case screen.
- Moderator reads of teen spaces and teen messages: allowed, each read writes an audit row (who, what, when, why chosen from a list).
- Pre-launch checklist in Admin: insurance confirmed, policy approved, lead named, training done; each tick audited. The module 01 interlock reads it.

## Data
- `safeguarding_cases` (new): id, report_id, status, assigned_to, created_at, closed_at
- `safeguarding_notes` (new, append only)
- `teen_launch_checklist` (new): item, done_by, done_at

## Routes (data service)
- `POST /concerns` (any signed-in member)
- `GET/POST /admin/safeguarding/*` (lead, deputy, Super Admin; audited)

## Screens
- Report a concern
- Admin › Safeguarding (cases, checklist)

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
- Lead: the owner, for now (decided). Deputy still to be named before launch.
- Escalation policy and mandatory reporting (LEGAL-REVIEW G1)
- Insurance (G4)
