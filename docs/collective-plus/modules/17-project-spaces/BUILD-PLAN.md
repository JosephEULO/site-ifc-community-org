# Project spaces

**Status:** planned, not built. **Size:** S. **Build phase:** 3 (Working together).

| | |
|---|---|
| Switch (R-001) | `project_spaces`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `projects` (needs it on) |
| Group | work |
| Collective+ option | Creator |
| Depends on modules | 01 |

## Why
A private workspace for a project's team: discussion, files, events.

## Merged or redundant items
- Overlaps with Rooms: like Chapter Rooms, each project gets its own private Room, so reuse Rooms instead of building a new space

## Reuse what's already built
- Rooms (Spaces) and the Chapter Rooms pattern
- Project teams

## What to build
- A project owner opens a private Room for the project; team members join automatically.
- Leaving the team leaves the Room.

## Data
- `projects.room_id`

## Routes (data service)
- `POST /projects/:id/room`

## Screens
- "Open project space" on the project page

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- None
