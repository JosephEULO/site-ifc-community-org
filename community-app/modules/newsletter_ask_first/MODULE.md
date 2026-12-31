# Newsletter: ask first (`newsletter_ask_first`)

Task PRIV-001 (December 31, 2026).

## What it is

The newsletter goes only to members who chose it.

## Switch and level

- Switch: `newsletter_ask_first`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: `privacy_care`. While it is off, this is off too.

## How it is built

- One extra rule on who gets it (`newsletterChoice.js`), used for the count, the send and the last check before each email.
- Choosing means the setting, or confirming the public form with the same address before joining. The setting wins.
- A member who never chose reads as off in their setup and in Settings, with words that ask instead of tell.
- A member who signs up on the public form without having chosen gets the confirm email like anyone else.

## Before switching it on

**Switching it on stops the newsletter for every member who never chose it themselves**, until they switch it on. Tell them first.

## Turning it off again

Switch it off: every member gets it again unless they said no. Choices made meanwhile are kept.
