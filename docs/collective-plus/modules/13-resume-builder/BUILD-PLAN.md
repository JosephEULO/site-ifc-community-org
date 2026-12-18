# Résumé builder

**Status:** planned, not built. **Size:** M. **Build phase:** 3 (Working together).

| | |
|---|---|
| Switch (R-001) | `resume_builder`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `members` (needs it on) |
| Group | people |
| Collective+ option | Talent (Creator gets a crew version) |
| Depends on modules | 01 |

## Why
A clean, printable acting or crew résumé made from what is already on the profile.

## Merged or redundant items
- None

## Reuse what's already built
- Profile sections (credits, special skills, headshots), roles, member card styling

## What to build
- One click builds a one-page résumé from the profile: name, contact the member chooses, credits, training, skills, headshot.
- Two layouts (actor, crew); download as PDF; share link.

## Data
- None new (reads the profile); optional `resume_settings`

## Routes (data service)
- `GET /me/resume` (PDF or HTML)

## Screens
- Profile › Résumé

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- None
