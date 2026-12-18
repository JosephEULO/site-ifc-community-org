# Advanced Rough Cuts tools

**Status:** planned, not built. **Size:** M. **Build phase:** 4 (Creator tools and IndieMDb).

| | |
|---|---|
| Switch (R-001) | `rough_cuts_advanced`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `rough_cuts` (needs it on) |
| Group | showcase |
| Collective+ option | Creator |
| Depends on modules | 01 |

## Why
Better feedback on works in progress.

## Merged or redundant items
- None

## Reuse what's already built
- Rough Cuts, comments, private sharing

## What to build
- Notes at a timecode, versions of the same cut, and inviting specific reviewers only (private review).
- A notes summary the filmmaker can download.

## Data
- `rough_cut_versions`, `rough_cut_notes.timecode`, `rough_cut_reviewers`

## Routes (data service)
- Version, note and reviewer routes

## Screens
- Rough Cut page: version picker, timecoded notes

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Which tools matter most to you: timecodes, versions, private reviewers?
