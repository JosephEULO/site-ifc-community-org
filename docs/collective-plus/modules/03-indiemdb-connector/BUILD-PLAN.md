# IndieMDb connector

**Status:** planned, not built. **Size:** M. **Build phase:** 0 (Foundation (build first)).

| | |
|---|---|
| Switch (R-001) | `indiemdb_connector`, off by default, in both Super Admin areas |
| Level | connector |
| Parent / gate | `app_indiemdb` (needs it on) |
| Group | staff |
| Collective+ option | Foundation (no member-facing option) |
| Depends on modules | none |

## Why
Both IndieMDb items need the same thing first: IndieMDb reading members and projects from the community. Building it once avoids doing it twice.

## Merged or redundant items
- The shared base for "Enhanced IndieMDb profile" (module 15) and "IndieMDb project pages" (module 21)

## Reuse what's already built
- `app_indiemdb` switch and site (exists, "doesn't call the data service yet")
- The sign-in pattern used by the Festivals, Member cards and Studio sites

## What to build
- IndieMDb signs members in through the community, like the other sites.
- A read-only API for IndieMDb: a member's public profile and credits, a project's public page data. Only what the member or project owner made public.
- A link from a community profile or project to its IndieMDb page.

## Data
- No new member data; IndieMDb keeps its own film records and links them by community id

## Routes (data service)
- `GET /indiemdb/people/:handle`, `GET /indiemdb/projects/:id` (public fields only)

## Screens
- "View on IndieMDb" on profiles and projects (switch on)

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Is IndieMDb public on the web, or members only?
