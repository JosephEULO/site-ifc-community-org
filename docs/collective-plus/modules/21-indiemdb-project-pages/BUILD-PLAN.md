# IndieMDb project pages

**Status:** planned, not built. **Size:** M. **Build phase:** 4 (Creator tools and IndieMDb).

| | |
|---|---|
| Switch (R-001) | `indiemdb_projects`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `indiemdb_connector` (needs it on) |
| Group | work |
| Collective+ option | Creator |
| Depends on modules | 01, 03 |

## Why
Projects appear as pages on IndieMDb, with cast and crew linked.

## Merged or redundant items
- Shares its base with the Enhanced IndieMDb profile (module 15); both need module 03 first

## Reuse what's already built
- Module 03 connector, Projects and teams

## What to build
- The owner publishes a project to IndieMDb; cast and crew who agreed are linked.

## Data
- `projects.indiemdb_public`

## Routes (data service)
- Through module 03

## Screens
- Project › Publish to IndieMDb

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- None
