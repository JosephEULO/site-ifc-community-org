# Indie Film Catalyst resources

**Status:** planned, not built. **Size:** S. **Build phase:** 4 (Creator tools and IndieMDb).

| | |
|---|---|
| Switch (R-001) | `catalyst_resources`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `resources` (needs it on) |
| Group | learn |
| Collective+ option | Creator |
| Depends on modules | 01 |

## Why
A curated set of funding, development and packaging resources.

## Merged or redundant items
- Overlaps with the Resource Library: build it as a members-only collection inside Resources, not a new system

## Reuse what's already built
- Resource Library (items, categories, files)

## What to build
- A **Catalyst** collection in the Resource Library, unlocked by Collective+ Creator.
- Staff mark items as Catalyst.

## Data
- `resources.collection` adds `catalyst`

## Routes (data service)
- Existing resource routes with a collection filter

## Screens
- Resources › Catalyst tab

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- **What is Indie Film Catalyst?** It needs a definition from you before anything is built.
