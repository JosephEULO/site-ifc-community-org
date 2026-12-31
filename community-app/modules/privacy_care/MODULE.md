# Privacy care (`privacy_care`)

Task PRIV-001 (December 31, 2026).

## What it is

The parent switch for looking after members' information. On its own it changes nothing: each part below has its own switch, and with this one off none of them runs.

## Switch and level

- Switch: `privacy_care`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: none.

## How it is built

- `cloudflare/data/src/modules/privacyCare.js` holds what the parts share: the deletion queue, the time limits, the union yes and the removal record.
- Tables (`0490_privacy_care.sql`): `privacy_erasures`, `privacy_union_consent`, `privacy_removals`.
- Two jobs on the existing Cron Triggers: `privacy-erasures` every 10 minutes, `privacy-daily` once a day.
- Tests for every part: `cloudflare/data/test/privacy-care.test.mjs`.

## Before switching it on

Apply `0490_privacy_care.sql` first. Before it runs, every part answers as if it weren't there.

## Turning it off again

Switch any part off and it stops. Two things still run on purpose: deletions already queued are finished, and removal records past their two years go.
