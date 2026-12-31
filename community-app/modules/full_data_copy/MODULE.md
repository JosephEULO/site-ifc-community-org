# Full download (`full_data_copy`)

Task PRIV-001 (December 31, 2026).

## What it is

A member's download of their own information also holds the rest: listings, votes, bookmarks, messages they sent, their sign-up card and what the website has.

## Switch and level

- Switch: `full_data_copy`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: `privacy_care`. While it is off, this is off too.

## How it is built

- `cloudflare/data/src/modules/privacyExport.js`: an explicit list of tables, each read by the member's own id.
- Left out on purpose: staff notes, who on the team decided something, security values, and what another member did about them, such as a block or a report. A decision on their account is included, without who made it.
- If the website's database can't be read, the download says so.

## Before switching it on

None beyond the switch.

## Turning it off again

Switch it off: the download is as it was.
