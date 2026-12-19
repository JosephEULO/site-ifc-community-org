# Test plan: Age at the door

## Automated (must pass before the pull request)
- **Switch (R-001):** `teen_age_gate` registered, off by default, seeded off by its migration, in both Super Admin areas, in the `you` group, under `teen_membership`. In the `welcomeModules.test.ts` `SWITCHES` list and the catalog sync test.
- **Off:** nothing new shows; new routes answer `404 module_off`; every existing test passes unchanged (regression).
- **Fail closed:** with this switch off but a teen-band account present, the teen's limits still hold.
- Under 13: zero rows added in every table (count every table before and after)
- Under 13 via Google/Facebook/Apple: same
- Blocked or unreviewed place: zero rows
- 13-17: account locked, `teen_pending`, not in the Lounge
- 18+: identical to today (regression on the existing join tests)
- Changed birth date between steps refused
- Invite-only on: under-13 refused before the invite is looked up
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
