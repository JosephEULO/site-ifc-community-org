# Russian (Русский): needs a native speaker

Translated by Claude on Dec 23 2026 (LANG-015), not by a native speaker. Russian ships switched off: have it read through before
a Super Admin turns it on in Admin, Modules. Tone and plural forms: `../README.md`.

## Strings to check

One line each: `namespace:key` | English | Russian | why it is unsure.

_The translators’ notes go here._

## Counts to check

These English phrases drop the number for exactly 1 ("Once", "You skipped one step"). In Russian the same form is used for 21, 31, 41 ..., so it needs {{count}}. Run
`node scripts/check-i18n.mjs --warnings` for the ones that still leave the number out:
`admin:Onboarding.invitedOn`, `admin:Onboarding.mail.opens`, `admin:Onboarding.mail.times`,
`admin:InvitationCard.timeline.opens`, `admin:InvitationCard.insights.lastOf`, `onboarding:Finished.skipped`.
