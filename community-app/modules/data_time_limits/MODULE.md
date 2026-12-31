# Time limits (`data_time_limits`)

Task PRIV-001 (December 31, 2026).

## What it is

Information goes when its time is up: sign-ups who never joined and contact messages after 12 months, staff activity lines after 3 years (owner, December 31, 2026).

## Switch and level

- Switch: `data_time_limits`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: `privacy_care`. While it is off, this is off too.

## How it is built

- Limits: `LIMITS` in `privacyCare.js`. The staff log's limit fills in only when the Super Admin hasn't set one; the daily upkeep removes those lines as it does today.
- A sign-up belonging to a current member is never touched: it goes with their account.
- Contact messages sent as a concern are left for a person.

## Before switching it on

**The first run removes everything already past its limit, and that can't be undone.** Look at the upkeep preview and the backup first.

## Turning it off again

Switch it off: nothing more is removed. What went stays gone.
