# Removed-member record (`removal_record`)

Task PRIV-001 (December 31, 2026).

## What it is

When the team removes a member, their address is kept scrambled, with the reason and the date, for two years. The owner believes in second chances, with proof of change (December 31, 2026).

## Switch and level

- Switch: `removal_record`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: `privacy_care`. While it is off, this is off too.

## How it is built

- If that address signs up again, the Super Admin sees a note on the card, with a question to ask: what has changed, and how can you show it?
- **It informs and never blocks.** The card can be invited like any other.
- No address, name or id is kept, only an HMAC made with the service's own secret. A changed secret makes old records unmatchable.
- The Delete dialog asks for the reason. A removal from the trash asks for none and is kept as Other.
- Someone who deletes their own account is never recorded, and neither is an invite nobody accepted.

## Before switching it on

None beyond the switch and `0490_privacy_care.sql`.

## Turning it off again

Switch it off: nothing new is kept and no note shows. Records still go at two years.
