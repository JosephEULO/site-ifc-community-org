# Test plan: Collective+ rewards engine (beta step 2)

## Automated (must pass before the pull request)
- **Switch (R-001):** registered, off by default, seeded off by its migration, in both Super Admin areas, in the right group, with gate `beta_builder_scorecard`. Added to `welcomeModules.test.ts`-style checks and the catalog sync test.
- **Off:** nothing new shows; routes refuse or answer empty; existing behaviour unchanged.
- **Access:** the right Collective+ option gets it; others see a preview with "Part of Collective+ …"; Studio included where it should be.
- Founding member at 700 points has 12 pending months; Beta Tester at 260 has 6 and no more from steps
- 100 points past the cap adds a month, up to 4
- All four phases adds 1; Tester of the Phase adds 1; never past 18 / 12
- Reversed points never take back approved months; they do cancel pending ones above the new total
- Approving creates a grant; declining does not; both audited
- **Full suites:** data Worker `npm test`, app `vitest run`, all six `tsc` projects.

## Manual, on each device (beta phases)
- [ ] Desktop: Chrome and Safari
- [ ] Mobile: iPhone and Android at 390px wide, nothing spills sideways
- [ ] Tablet: iPad and iPad mini
- [ ] Super Admin "View as" each option shows the right thing

## Becomes a To test item
When it's switched on for the beta, add a To test card per device so testers can earn Beta points for checking it.
