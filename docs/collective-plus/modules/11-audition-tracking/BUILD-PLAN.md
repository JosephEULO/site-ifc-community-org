# Audition tracking

**Status:** planned, not built. **Size:** M. **Build phase:** 1 (Talent: the casting set).

| | |
|---|---|
| Switch (R-001) | `audition_tracking`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `casting` (needs it on) |
| Group | work |
| Collective+ option | Talent (and the poster side for Creator) |
| Depends on modules | 01, 10 |

## Why
Performers see where each application stands; posters move applicants through stages.

## Merged or redundant items
- None

## Reuse what's already built
- Casting applications and their notifications

## What to build
- Stages: Applied, Viewed, Shortlisted, Callback, Booked, Not this time.
- Posters move applicants; applicants see their stage and get a notification.
- A "My auditions" page for performers.

## Data
- `listing_applications.stage`, `stage_changed_at`

## Routes (data service)
- `POST /applications/:id/stage`, `GET /me/auditions`

## Screens
- My auditions; stage buttons on the poster's applicant list

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Should "Not this time" notify the performer, or stay quiet?
