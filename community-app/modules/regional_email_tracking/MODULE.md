# Email tracking by region (`regional_email_tracking`)

Task PRIV-001 (December 31, 2026).

## What it is

Opens and clicks aren't tied to anyone in the EU, the wider EEA or the UK (owner, December 31, 2026). Everyone else is as before.

## Switch and level

- Switch: `regional_email_tracking`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: `privacy_care`. While it is off, this is off too.

## How it is built

- `cloudflare/data/src/regionalTracking.js` adds `contactPixelTrackingConsent: false` to the recipient of each email sent through Brevo.
- The EU's outermost regions and Åland count as the EU. A country is read as a code or as the country list writes it.
- **Someone whose country we don't know, or can't read, isn't tracked either.** When the lookup fails, the email still goes, untracked.
- Emails sent from Brevo's own site aren't covered; only what the community sends.

## Before switching it on

**It works only once Brevo's per-contact tracking consent setting is on for the account.** That is the owner's step in Brevo.

## Turning it off again

Switch it off: emails are built exactly as before.
