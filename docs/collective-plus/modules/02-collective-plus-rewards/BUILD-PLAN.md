# Collective+ rewards engine (beta step 2)

**Status:** planned, not built. **Size:** M. **Build phase:** 0 (Foundation (build first)).

| | |
|---|---|
| Switch (R-001) | `beta_rewards`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `beta_builder_scorecard` (needs it on) |
| Group | you |
| Collective+ option | All |
| Depends on modules | 01, beta_points (PR #96) |

## Why
Turns Beta points into months of Collective+, as approved: 12 steps for Founding Members, 6 for Beta Testers, plus the effort bonus.

## Merged or redundant items
- Granting free months of Collective+ as a testing reward

## Reuse what's already built
- `beta_points` ledger (PR #96)
- `builder_rewards` approval flow from PR #92 (pending → Super Admin approves or declines, audited)
- Module 01 grants

## What to build
- Steps: 25, 60, 100, 150, 200, 260, 320, 390, 460, 540, 620, 700 Beta points; one month of Collective+ each.
- Caps: Founding Members (signed up before Jan 1, 2027) 12 base months, Beta Testers 6.
- Effort bonus, up to +6: +1 per 100 Beta points past the cap (max +4), +1 for testing in all four phases, +1 for Tester of the Phase (named by the Super Admin).
- Each month is a pending reward; the Super Admin approves (in batches) and approval creates a module 01 grant on the member's chosen option.
- The member chooses or changes their option (Emerging, Talent, Creator, Talent & Creator) any time; pending months follow it.
- Founding vs Beta is read from the account creation date.

## Data
- Reuse `builder_rewards` (months, option, status) with a new `kind` value `collective_plus_month`; add `tester_of_phase` (phase_id, profile_id, named_by, named_at)

## Routes (data service)
- `GET /builder/me` adds steps, months earned, cap, bonus
- `POST /admin/beta/tester-of-phase` (Super Admin, audited)
- `POST /admin/builder/rewards/approve-batch`

## Screens
- Scorecard: the 12-step row, months earned, bonus progress
- Admin › Beta Builders: approve months in batches, name Tester of the Phase

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- When members end up with more months than the beta lasts, do the months start at launch (Apr 19, 2027) or when approved?
