# Self-tape uploads with an application

**Status:** planned, not built. **Size:** M. **Build phase:** 1 (Talent: the casting set).

| | |
|---|---|
| Switch (R-001) | `self_tape_uploads`, off by default, in both Super Admin areas |
| Level | feature |
| Parent / gate | `casting` (needs it on) |
| Group | work |
| Collective+ option | Talent |
| Depends on modules | 01 |

## Why
Performers attach a self-tape when they apply; today a call can only say it wants one.

## Merged or redundant items
- Pairs with Audition tracking (module 11); build this first

## Reuse what's already built
- Casting applications, the media upload pipeline (R2, private buckets), Screening Room video embeds

## What to build
- When a call asks for a self-tape, the application takes one video (upload, up to a size limit) or a link.
- Only the applicant and the call's poster can watch it.
- Uploads are kept 90 days after the call closes, then removed.

## Data
- `listing_applications.self_tape_path` / `self_tape_url`; a private `self-tapes` bucket

## Routes (data service)
- Upload URL route; existing apply route takes the tape

## Screens
- Apply form; the poster's applicant list plays the tape

## Rules every module follows
- Off by default; a missing switch reads as off. Turning it off hides the feature and keeps the data.
- Access is checked against Collective+ `ENTITLEMENTS` (module 01), never level names.
- Hidden, trashed, deleted and hibernated members never appear; blocks and "who can message me" are respected.
- Every staff action is in the Audit log. No secrets in code. No billing changes.
- Words in English, Spanish, French and Portuguese.

## Questions for the owner
- Upload size limit and storage budget?
