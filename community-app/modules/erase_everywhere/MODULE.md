# Delete everywhere (`erase_everywhere`)

Task PRIV-001 (December 31, 2026).

## What it is

When an account is deleted (by the member, the Super Admin or the trash), the website's sign-up lists, Brevo's contact and email log, OneSignal and the member's uploads are cleared too.

## Switch and level

- Switch: `erase_everywhere`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: `privacy_care`. While it is off, this is off too.

## How it is built

- The work is written into `privacy_erasures` in the same all-or-nothing batch as the delete, one row per place and address, so it can't be forgotten. If the table isn't there yet, nothing is queued and the log says so.
- The 10-minute job does it, and tries again (10 minutes, 20, 40, up to a day) when a place can't be reached. It never gives up; after a day Site health says so.
- The address or id in a row is blanked the moment its job is done. The log carries the job and a count, never an address.
- The website's database can't be bound read only. The only writes to it are the fixed statements in `FRONT_SQL`.
- Addresses: the one they sign in with and the ones on their own sign-up cards (`memberAddresses.js`). One that another account signs in with, or another member's card holds, is that person's, and stays. In Brevo the address they sign in with is theirs, whoever's old card also has it.
- The community's own newsletter list is cleared under the same addresses.
- Uploads: their pictures, project files and every challenge script they sent, then the nightly backup's copies of the same files (`current/` and `versions/`).
- Someone who signs up again with the same address after deleting keeps the new sign-up, what belongs to it, their photo and their emails. A card counts by the newer of its two dates, because the website renews an old card in place.
- **A message sent to us as a concern is left for a person.** It may be about someone's safety.

## Before switching it on

Needs the `FRONT_DB` and `MEDIA` bindings and the Brevo and OneSignal keys the site already has. A missing one keeps its row waiting.

## Turning it off again

Switch it off: new deletions queue nothing. What is already queued is still finished.
