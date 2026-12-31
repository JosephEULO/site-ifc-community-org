# Union status: ask first (`union_status_consent`)

Task PRIV-001 (December 31, 2026).

## What it is

A union status on an Actors & Crew listing is kept only when the member ticks a box agreeing to it. In the EU and the UK, union membership is specially protected information.

## Switch and level

- Switch: `union_status_consent`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: `privacy_care`. While it is off, this is off too.

## How it is built

- The yes is a row in `privacy_union_consent`, saved with the listing. Clearing the status, or deleting the listing, removes it.
- A status saved before stays hidden from others until that member agrees.
- `GET /talent/union-ask` tells the form whether to ask.

## Before switching it on

None beyond the switch and `0490_privacy_care.sql`.

## Turning it off again

Switch it off: every status shows again, as before. The yeses stay saved.
