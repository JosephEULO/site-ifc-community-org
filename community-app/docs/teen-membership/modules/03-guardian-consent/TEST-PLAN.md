# Test plan: Guardian consent

## Automated (must pass before the pull request)
- **Switch (R-001):** `teen_guardian_consent` registered, off by default, seeded off by its migration, in both Super Admin areas, in the `you` group, under `teen_membership`. In the `welcomeModules.test.ts` `SWITCHES` list and the catalog sync test.
- **Off:** nothing new shows; new routes answer `404 module_off`; every existing test passes unchanged (regression).
- **Fail closed:** with this switch off but a teen-band account present, the teen's limits still hold.
- Locked teen can reach only the waiting page and Sign out (every route refused otherwise)
- Agree writes a consent record with who, when, version; unlocks
- Decline and expiry delete the account and its rows
- Token single use, expiring, hashed at rest
- Guardian email equal to teen email refused
- Version change re-asks; withdrawal locks
- Outbox row queued but not sent while sending switches are off
- Switch off: no guardian routes answer
- **Never print member data:** admin responses are counts unless one record is opened, and that open is audited.
- **Full suites:** data Worker `npm test` (add new test files to the list in `cloudflare/data/package.json`), app `vitest run`, and `./node_modules/.bin/tsc --noEmit -p` on tsconfig.json, tsconfig.node.json, cloudflare/media, cloudflare/functions, cloudflare/scheduler, superadmin.
- Test emails use `@example.test` addresses.

## Manual, on each device (before the owner turns it on)
- [ ] Desktop: Chrome and Safari
- [ ] Mobile: iPhone and Android at 390px wide, nothing spills sideways
- [ ] Tablet: iPad and iPad mini
- [ ] Super Admin "View as teen" and "View as adult" show the right thing

## Before launch
- [ ] Matching LEGAL-REVIEW.md items answered and copied into settings
- [ ] Independent review by another agent recorded in VERIFICATION-LOG.md
