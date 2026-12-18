# Beginner-friendly collaboration matching

**Status:** planned, not built. **Size:** M. **Build phase:** 3 (Working together).

| | |
|---|---|
| Switch (R-001) | `collab_matching`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `projects` (needs it on) |
| Group | work |
| Collective+ option | Emerging |
| Depends on modules | 01 |

## Why
Helps newer members find projects that welcome beginners, and projects find them.

## Merged or redundant items
- Overlaps with Actors & Crew, Projects and Indie Crews: build it as a feature of Projects (a "Beginners welcome" flag plus suggestions), not a new system

## Reuse what's already built
- Projects and teams, Actors & Crew listings, member roles and location, Indie Crews

## What to build
- Projects can be marked **Beginners welcome** with the roles they'd teach.
- Emerging members get a weekly "Projects that welcome you" list, by role and location.
- One-tap "I'd like to help" that sends the project owner a request.

## Data
- `projects.beginners_welcome`, `projects.learn_roles`, `project_interest`

## Routes (data service)
- `GET /projects/beginner-friendly`, `POST /projects/:id/interest`

## Screens
- A filter on Projects, a card on Discover for Emerging members

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Should matching also suggest a mentor (module 06) on the project?
