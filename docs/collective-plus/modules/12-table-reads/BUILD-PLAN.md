# Table reads

**Status:** planned, not built. **Size:** S. **Build phase:** 3 (Working together).

| | |
|---|---|
| Switch (R-001) | `table_reads`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `events` (needs it on) |
| Group | rooms_events |
| Collective+ option | Talent and Creator |
| Depends on modules | 01 |

## Why
Writers get their script read; performers get to read.

## Merged or redundant items
- Mostly redundant with Events + Rooms + Live: a table read is an event kind with roles to sign up for and script sides to share, so build it as a feature of Events

## Reuse what's already built
- Events (RSVP), Live / Realtime video for online reads, private files

## What to build
- Event kind **Table read**: the host lists characters; performers sign up for a role; the host confirms.
- Script sides shared privately with confirmed readers.

## Data
- `event_roles`, `event_role_signups`; private sides file

## Routes (data service)
- `POST /events/:id/roles/:role/signup`, host confirm

## Screens
- Table reads filter in Events; a role list on the event page

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- None
