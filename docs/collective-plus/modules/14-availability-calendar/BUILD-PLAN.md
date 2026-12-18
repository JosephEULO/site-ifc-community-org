# Availability calendar

**Status:** planned, not built. **Size:** M. **Build phase:** 3 (Working together).

| | |
|---|---|
| Switch (R-001) | `availability_calendar`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `talent` (needs it on) |
| Group | people |
| Collective+ option | Talent and Creator |
| Depends on modules | 01 |

## Why
Shows the dates a member is free or booked, so they're found for the right shoots.

## Merged or redundant items
- Extends the existing availability status (Available now / from / booked); not a new system

## Reuse what's already built
- `AVAILABILITY_LABEL` and Actors & Crew listings

## What to build
- Members mark date ranges as available or booked.
- Actors & Crew search can filter by "available on these dates".
- Only Creator/Studio can search by dates; everyone sees the summary.

## Data
- `availability_ranges`

## Routes (data service)
- `GET/PUT /me/availability`, search filter

## Screens
- Profile › Availability; a date filter on Actors & Crew

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- None
