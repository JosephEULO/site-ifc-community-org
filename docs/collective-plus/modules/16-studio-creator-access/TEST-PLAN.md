# Test plan: Limited Studio access for Creator

## Automated (must pass before the pull request)
- **Switch (R-001):** registered, off by default, seeded off by its migration, in both Super Admin areas, in the right group, with gate `app_studio`. Added to `welcomeModules.test.ts`-style checks and the catalog sync test.
- **Off:** nothing new shows; routes refuse or answer empty; existing behaviour unchanged.
- **Access:** the right Collective+ option gets it; others see a preview with "Part of Collective+ …"; Studio included where it should be.
- Creator can create 1 production, not 2
- Studio has no limit
- Community sees a preview only
- **Full suites:** data Worker `npm test`, app `vitest run`, all six `tsc` projects.

## Manual, on each device (beta phases)
- [ ] Desktop: Chrome and Safari
- [ ] Mobile: iPhone and Android at 390px wide, nothing spills sideways
- [ ] Tablet: iPad and iPad mini
- [ ] Super Admin "View as" each option shows the right thing

## Becomes a To test item
When it's switched on for the beta, add a To test card per device so testers can earn Beta points for checking it.
