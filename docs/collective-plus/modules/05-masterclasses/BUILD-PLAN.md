# Masterclasses

**Status:** planned, not built. **Size:** S. **Build phase:** 2 (Emerging: learning).

| | |
|---|---|
| Switch (R-001) | `masterclasses`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `events` (needs it on) |
| Group | learn |
| Collective+ option | Emerging (some open to all) |
| Depends on modules | 01 |

## Why
Expert-led sessions with a recording members can watch later.

## Merged or redundant items
- Partly redundant with Events: a masterclass is a special kind of event plus a recording, so it should be built as a feature of Events, not a separate system

## Reuse what's already built
- Events (kinds, RSVP, registration), Live (streams), Screening Room embed links for recordings

## What to build
- A new event kind **Masterclass** with an instructor (member or guest) and an optional recording link after it ends.
- A Masterclasses page: upcoming and past (recordings).
- Which masterclasses need Collective+ Emerging is set per event.

## Data
- `events.kind` adds `masterclass`; `events.recording_url`, `events.instructor`

## Routes (data service)
- Existing event routes; `GET /events?kind=masterclass`

## Screens
- Level-Up › Masterclasses; badge on event cards

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Will recordings be hosted (Cloudflare Stream) or links to YouTube/Vimeo?
