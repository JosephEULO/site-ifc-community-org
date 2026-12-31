# Delete everywhere (`erase_everywhere`)

Task PRIV-001 (December 31, 2026).

## What it is

When an account is deleted (by the member, the Super Admin or the trash), the website's sign-up lists, Brevo's contact and email log, OneSignal and the member's uploads are cleared too.

## Switch and level

- Switch: `erase_everywhere`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: `privacy_care`. While it is off, this is off too.

## How it is built

- The work is written into `privacy_erasures` in the same all-or-nothing batch as the delete, one row per place, so it can't be forgotten.
- The 10-minute job does it, and tries again (10 minutes, 20, 40, up to a day) when a place can't be reached. It never gives up; after a day Site health says so.
- The address or id in a row is blanked the moment its job is done. The log carries the job and a count, never an address.
- The website's database can't be bound read only. The only writes to it are the fixed statements in `FRONT_SQL`.
- Someone who signs up again with the same address after deleting keeps the new sign-up and their emails.
- **A message sent to us as a concern is left for a person.** It may be about someone's safety.

## Before switching it on

Needs the `FRONT_DB` and `MEDIA` bindings and the Brevo and OneSignal keys the site already has. A missing one keeps its row waiting.

## Turning it off again

Switch it off: new deletions queue nothing. What is already queued is still finished.
