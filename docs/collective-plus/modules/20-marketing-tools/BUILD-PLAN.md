# Marketing tools

**Status:** planned, not built. **Size:** M. **Build phase:** 4 (Creator tools and IndieMDb).

| | |
|---|---|
| Switch (R-001) | `marketing_tools`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `projects` (needs it on) |
| Group | work |
| Collective+ option | Creator |
| Depends on modules | 01 |

## Why
Helps filmmakers promote finished work.

## Merged or redundant items
- None

## Reuse what's already built
- Projects (images, banners), Screening Room, member cards styling

## What to build
- An electronic press kit page per project: logline, synopsis, stills, trailer, credits, contact.
- Share cards for social media made from the project's images.
- A public link the filmmaker controls.

## Data
- `project_epk`

## Routes (data service)
- `GET/PUT /projects/:id/epk`, public `GET /epk/:slug`

## Screens
- Project › Press kit

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Which marketing tools matter most: press kit, share cards, or something else?
