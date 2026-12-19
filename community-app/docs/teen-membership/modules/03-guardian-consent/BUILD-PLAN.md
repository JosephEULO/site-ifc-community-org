# Guardian consent

**Status:** planned, not built. **Size:** M. **Build phase:** 1 The door. Part of the [Teen (13-17) Membership Workflow](../../README.md). A lawyer reviews before launch ([LEGAL-REVIEW.md](../../LEGAL-REVIEW.md)).

| | |
|---|---|
| Switch (R-001) | `teen_guardian_consent`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | teen_membership |
| Group | you |
| Depends on modules | 01, 02, 04 |
| Existing modules touched | `email.js` outbox, `notify.js`, sign-in tokens, Code of Conduct gate pattern (PR #89) |

## Why
A teen's account stays locked until a parent or legal guardian confirms they are the guardian and agrees to the teen terms, and we keep proof of who, when and which version.

## Reuse what's already built
- The email outbox (`email.js`, `email_outbox`) and its sending switches; nothing sends until the owner turns sending on
- The Code of Conduct gate's versioning pattern (PR #89): a version string in the document and a constant that must match, checked by a test
- Sign-in code tokens for a one-time, expiring guardian link

## What to build
- Teen gives a guardian email (must differ from the teen's own).
- Guardian link (single use, expires with the pending account): page says who asked, what the IFC is, what teens can and can't do, the teen terms and teen privacy notice. Guardian ticks "I am this person's parent or legal guardian" and "I agree to the teen terms", types their name, presses Agree, or presses Decline.
- Agree: `consent_records` row; account unlocked to `teen`. Decline: account and its data deleted; guardian sees a confirmation.
- No answer in N days (setting, default 14, needs legal review): pending account and data deleted by the daily job.
- Terms version changes: guardians asked again; teen limited to read-only until they agree (needs legal review B8).
- Guardian can withdraw: link in every guardian email; withdrawal locks and schedules deletion.
- Super Admin: counts by state (pending, agreed, declined, expired, withdrawn); opening one record is audited.

## Data
- `guardian_requests` (new): id, teen_profile_id, guardian_email, token_hash, expires_at, status
- `consent_records` (new, append only): id, teen_profile_id, guardian_email, guardian_name, confirmed_guardian (1), terms_version, privacy_version, method (`email_link`), agreed_at, withdrawn_at, ip_hash
- Retention per LEGAL-REVIEW B3

## Routes (data service)
- `POST /teen/guardian` (teen, pending)
- `GET /guardian/:token`, `POST /guardian/:token/agree`, `POST /guardian/:token/decline`, `POST /guardian/:token/withdraw` (public, rate limited)
- `GET /admin/teen/consents` (Super Admin, counts; single record audited)

## Screens
- Teen: "Ask your parent or guardian"
- Guardian consent page
- Admin › Teen membership › Consents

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
- Parents get no activity dashboard at launch (owner decision); withdraw and deletion only
- Is email plus guardian confirmation enough? (LEGAL-REVIEW B1)
- Pending account lifetime (B4)
