# Enhanced IndieMDb profile

**Status:** planned, not built. **Size:** M. **Build phase:** 4 (Creator tools and IndieMDb).

| | |
|---|---|
| Switch (R-001) | `indiemdb_profiles`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `indiemdb_connector` (needs it on) |
| Group | people |
| Collective+ option | Talent (and Creator) |
| Depends on modules | 01, 03 |

## Why
A member's credits appear as a richer page on IndieMDb.

## Merged or redundant items
- Shares its base with IndieMDb project pages (module 21); both need module 03 first

## Reuse what's already built
- Module 03 connector, profile credits

## What to build
- The member chooses to publish to IndieMDb; credits, headshot and reel appear there.
- Credits link to projects on IndieMDb when they exist.

## Data
- `profiles.indiemdb_public`

## Routes (data service)
- Through module 03

## Screens
- Settings › IndieMDb

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- None
