# Limited Studio access for Creator

**Status:** planned, not built. **Size:** S. **Build phase:** 4 (Creator tools and IndieMDb).

| | |
|---|---|
| Switch (R-001) | `studio_creator_access`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `app_studio` (needs it on) |
| Group | staff |
| Collective+ option | Creator |
| Depends on modules | 01 |

## Why
Creators get a taste of the Studio production tools; full Studio stays its own option.

## Merged or redundant items
- Mostly an entitlement in module 01 (which Studio features Creator unlocks, and limits); only the limits need building

## Reuse what's already built
- The Studio site (app_studio) and its sign-in

## What to build
- Creator can use Studio for 1 active production with core tools (call sheets, schedule); full Studio unlocks the rest.
- Limits read from module 01 `ENTITLEMENTS`.

## Data
- None new

## Routes (data service)
- Studio reads the member's option from `GET /collective-plus/me`

## Screens
- Studio shows "Part of Studio" on locked tools

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Which Studio tools does Creator get?
