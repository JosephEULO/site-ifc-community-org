# Guided learning paths

**Status:** planned, not built. **Size:** L. **Build phase:** 2 (Emerging: learning).

| | |
|---|---|
| Switch (R-001) | `learning_paths`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `lab_applications` (needs it on) |
| Group | learn |
| Collective+ option | Emerging |
| Depends on modules | 01 |

## Why
Step-by-step paths (for example "Your first short film") made of lessons, resources, events and challenges members already have.

## Merged or redundant items
- None

## Reuse what's already built
- Resource Library items, Events (workshops), Challenges and Lab content as path steps
- Badges for finishing a path

## What to build
- A path: title, level, ordered steps; each step points at a resource, event, challenge, video link or a short written lesson.
- Members start a path, tick steps off, see progress; finishing earns a badge.
- Staff create and order paths in Admin.

## Data
- `learning_paths`, `learning_path_steps`, `learning_path_progress`

## Routes (data service)
- `GET /learn/paths`, `POST /learn/paths/:id/start`, `POST /learn/steps/:id/done`, staff CRUD

## Screens
- Level-Up › Paths, a path page with progress, Admin › Paths

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Who writes the first paths, and how many at launch?
