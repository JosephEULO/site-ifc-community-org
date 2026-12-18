# Collective+ levels

**Status:** planned, not built. **Size:** M. **Build phase:** 0 (Foundation (build first)).

| | |
|---|---|
| Switch (R-001) | `collective_plus`, off by default, in both Super Admin areas |
| Level | module |
| Parent / gate | none |
| Group | you |
| Collective+ option | All |
| Depends on modules | none |

## Why
Every other module locks features by Collective+ option, so the options have to exist first.

## Merged or redundant items
- "The levels themselves" (already built: `community`, `storyteller`, `talent`, `filmmaker`, `studio` in `cloudflare/data/src/modules/admin.js` and `actor.js`)
- Renaming the levels to Collective+ Emerging, Talent and Creator
- The combined Talent & Creator option, with one account and one profile
- Limited Studio access just for Creator (an entitlement here, see module 16)

## Reuse what's already built
- The existing tiers and `TIERED_MODULE_IDS` (admin.js) that already lock modules by level
- `view_as` so the Super Admin can preview each option
- `mockBilling` / billing types (`PaidTierId`) for the names, without touching Stripe

## What to build
- Rename what members see: Emerging Storyteller → **Collective+ Emerging**, Talent → **Collective+ Talent**, Filmmaker → **Collective+ Creator**. Keep the stored ids (`storyteller`, `talent`, `filmmaker`) so nothing breaks.
- Add **Collective+ Talent & Creator** (`talent_creator`): it passes every check Talent passes and every check Creator passes. One account, one profile, one level.
- Membership itself stays **Community** at no cost. Studio stays as it is and is not a reward option.
- An entitlements table in code (`ENTITLEMENTS`): for each option, the module switches and limits it unlocks. Every later module reads this, never the level names directly.
- Grants: a member can hold a Collective+ option from a paid plan or from a reward (`collective_plus_grants`: member, option, starts, ends, source = reward or plan, granted by). The access check uses the best active grant.
- R-001: switch `collective_plus` (off) in both Super Admin areas. While off, the old names and rules stay.

## Data
- `collective_plus_grants` (new): id, profile_id, option, starts_at, ends_at, source (`reward`, `plan`, `staff`), source_id, granted_by, created_at, revoked_at
- No change to `subscriptions` or `billing_customers`

## Routes (data service)
- `GET /collective-plus/me`: my option, how I got it, when it ends
- `GET /admin/collective-plus/grants`, `POST /admin/collective-plus/grants`, `POST /admin/collective-plus/grants/:id/revoke` (Super Admin, audited)

## Screens
- Settings › Collective+: your option and end date
- Every "needs Talent tier" message now says "Part of Collective+ Talent"
- Admin › Collective+: grants list

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Should Talent & Creator be a reward option at the same number of months, or worth more steps?
