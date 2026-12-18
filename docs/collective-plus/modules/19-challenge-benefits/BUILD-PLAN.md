# Challenge benefits

**Status:** planned, not built. **Size:** S. **Build phase:** 4 (Creator tools and IndieMDb).

| | |
|---|---|
| Switch (R-001) | `challenge_benefits`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `challenges` (needs it on) |
| Group | showcase |
| Collective+ option | Creator (and Talent & Creator) |
| Depends on modules | 01 |

## Why
Collective+ Creator gets extras in film challenges.

## Merged or redundant items
- An entitlement inside Challenges, set in module 01; only the limits need building

## Reuse what's already built
- Challenges

## What to build
- Benefits by option, for example: early access to the brief, one extra entry, feedback from judges.

## Data
- Read from module 01 `ENTITLEMENTS`

## Routes (data service)
- Existing challenge routes check the benefit

## Screens
- "Collective+ Creator benefit" labels on challenges

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Which challenge benefits do you want?
