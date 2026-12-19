# Test plan: Teen policy core

## Automated (must pass before the pull request)
- **Switch (R-001):** `teen_membership` registered, off by default, seeded off by its migration, in both Super Admin areas, in the `you` group. In the `welcomeModules.test.ts` `SWITCHES` list and the catalog sync test.
- **Off:** nothing new shows; new routes answer `404 module_off`; every existing test passes unchanged (regression).
- **Fail closed:** with this switch off but a teen-band account present, the teen's limits still hold.
- `teenPolicy` truth table: every action × every band × switch on/off
- Unknown band or read error → teen limits (fail closed)
- Interlock: on refused until prerequisites on; prerequisites refuse off while teens exist
- No response from profiles, members, search or `GET /teen/me` contains `birth_date`
- Switch off: `teenPolicy` says adult for everyone; existing tests unchanged
- App/Worker rule parity test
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
