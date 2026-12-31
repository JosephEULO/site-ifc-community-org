# BANNER-001: the member banner, blended with a badge and laurel row

Records for this task, kept in one file because other open pull requests edit the shared logs (as REEL-002 does).
Owner's ask, Dec 31, 2026: combine the layout he liked with our member banner. He saw a mock-up first, then asked for the
build, with the faces of everyone the member is connected to.

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T01:40:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | BANNER-001 | In progress] Branch from main d15de252.
- **Kit feature `profile_banner_blend`** (You group, feature of core_profiles, off to start). It changes how the profile banner v2 (`profile_banner_v2`) is laid out, and does nothing while that switch is off. With this switch off, both the banner and the page under it are as they are today.
  - One row at the foot of the banner holds the featured badge, Founding Member, the pinned badges with the month each was earned, and festival laurels. It replaces the three places badges show today.
  - A connections line: how many, and up to eight faces (six on a phone).
  - One gold button (Connect, or Message once connected; Invite friends for the owner). Share gets its own button. Staff links move into the menu.
- **Privacy.** Until now a connection was seen only by the two people in it. With the switch on, signed-in members see a member's connections. Visitors never do. Each member can hide theirs in Settings, Privacy, which also takes their face off other members' banners. Blocks are respected both ways. The switch is the owner's to turn on.
- **Database.** One new table of the module's own (block 0470-0479), for that setting. Nothing existing changes. It runs only on the owner's yes.
- Affected: the member profile (Studio and classic layouts), its signed-out card, one new row in Settings, two new data-service routes and one setting route.
- Not affected: `ProfileOverview.tsx` and Featured Work (REEL-002, PR #215), member cards, the connections page.
- Rollback: turn the switch off, or revert the merge. The table can stay.

## MODULE-REGISTRY supplement

| Field | Value |
|---|---|
| ID, name | `profile_banner_blend`, "Profile banner: badge row and connections" |
| Kind, parent, level | Kit feature; `core_profiles`; every level from Community Member |
| Switch | Off to start; a missing row reads off. Needs `profile_banner_v2` on, checked by the app |
| Database | `0470_profile_banner_blend.sql`: `profile_banner_blend_settings` (block 0470-0479). Not applied anywhere |
| Routes | `GET /m/profile-banner-blend/members/:id`, `GET` and `PUT /m/profile-banner-blend/settings`, signed in only |
| Used by | Member profile (Studio and classic), its signed-out card, Settings > Privacy |
| Uses | Connections, badges, Founding Member, Screening Room film details, challenges, each under its own switch |
| Owner, status | Owner: Joseph Eulo. Built, not merged, not released, not switched on |

## BUILD-LOG supplement

- Correction: the starting entry above carries the wrong time; it was written at about 01:15 (see the commit f0c2a3d1).
- [2026-12-31T01:26:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | BANNER-001 | Completed, awaiting independent review] Built the module, the blended layout for wide screens and phones, the signed-out card, the Settings row and the tests. Details: `community-app/modules/profile_banner_blend/MODULE.md`.
- Shared files touched, each by a few lines: `ProfileBannerV2.tsx` (hands its pieces to the new layout while the switch is on), `StudioProfile.tsx`, `ProfilePage.tsx`, `BannerBadges.tsx`, `FoundingMemberBadge.tsx`, `SettingsPage.tsx`; data service `people.js` (three names exported), `public.js`, `memberLinks.js`, `moduleCatalog.js`.
- Overlap to expect with PR #215: the generated module files, `moduleCatalog.js`, `MIGRATION-BLOCKS.md` and the test list in `cloudflare/data/package.json`. Whichever merges second runs `pnpm gen:modules` again and keeps both entries.
- The door the modules use (`public.js`) grew by three names, so the list in `test/kit.test.mjs` that guards it was extended on purpose.

## VERIFICATION-LOG supplement

- [2026-12-31T01:26:00-05:00 | Claude Duet | BANNER-001 | builder's own checks, not an independent review]
  - `node scripts/modules/check.mjs`: 0 problems. Words in four languages carry the same keys.
  - Data service, in the builder's sandbox with Node's own SQLite standing in for Cloudflare's local runtime (the app's packages aren't installed there): the module's 10 tests pass. Removing the hide rule or either block rule makes them fail, as it should.
  - The app's own suites, types, lint and browser tests run on GitHub; results are on the pull request.
- Not checked: a real browser, a real phone or foldable, and the Spanish, French and Portuguese words by a native speaker.

## HANDOFF supplement

- Next: an independent review of the pull request's exact commit. Then, each on the owner's own yes: merge, release, apply `0470_profile_banner_blend.sql`, and switch on `profile_banner_blend` (and `profile_banner_v2` where it is off).
- Worth a careful look in review: the connection rules in `bannerBlend.js`, since this shows members something that was private.
- For the owner before it is switched on: members should be told their connections will show, and where to hide them.

## CHANGELOG supplement

- Unreleased: the member banner can show badges, Founding Member and festival laurels in one row, with a member's connections and one gold button (`profile_banner_blend`, off).
- [2026-12-31T01:45:00-05:00 | Claude Duet | BANNER-001 | builder's own checks] Full run on GitHub at 3cdd9233: types pass; 2,976 app tests pass and 2 fail, both wrong expectations in this task's own new screen test (a button's real name, and a film award the sample data also has). Fixed in the next commit, with a browser test at nine widths (`e2e/blended-banner.spec.ts`).
- [2026-12-31T02:00:00-05:00 | Claude Duet | BANNER-001 | recovery point] Before bringing main in: branch and GitHub both at 2c2cc59b, main at df1ca502 (PR #215 merged). The clash was in the five module list files named above; both entries are kept, the generated files were rebuilt with `scripts/modules/generate.mjs`, and `moduleCatalog.js` holds both entries in the generator's order (its own sync test on GitHub is the proof). A browser test now looks at the banner and Featured Work's two videos on one profile, at nine widths.
- [2026-12-31T02:24:00-05:00 | Claude Duet | BANNER-001 | recovery point] Before bringing main in again: branch and GitHub both at 4bb2af78, main at 7267a23d (PR #211 merged). No clash; the module script reports its files up to date, and the module check finds 0 problems.
- [2026-12-31T02:24:00-05:00 | Claude Duet | BANNER-001 | steps to go live] After an independent review of the exact commit, and each on the owner's own yes: merge; `0470_profile_banner_blend.sql` on production; production release; smoke test; switch on `profile_banner_blend`. There is no staging step: staging's database id in `wrangler.jsonc` is still the placeholder, so the staging release refuses to run. Read in production today: `profile_banner_v2` is on, and 0470 is the only migration file not applied.
- [2026-12-31T02:27:00-05:00 | Claude Duet | BANNER-001 | builder's own checks, not an independent review] Full run 52919583415 on 4bb2af78 (with #215 in): types pass; app tests 3,020 passed, 17 skipped, 0 failed; browser tests 267 passed, 7 failed. All the banner's nine widths pass, for a member and an admin, on computer and phone. Five failures are the ones main has too (member-levels-editor at 390 px, pilot-hq on computer and phone, kindness-cards-split, kindness-code-v2). The other two are one new test of this task, the banner beside two videos: its sample member is a writer, and writers have no reel section, so there were no videos to look at. The test now gives that member a camera role too.
- Data service, whole suite on the stand-in: 82 of 1,428 fail here and 81 on main, all but one the same tests (the stand-in has no R2, durable objects or crons). The extra one, in the support inbox, passes 3 of 3 times by itself.
- [2026-12-31T02:36:00-05:00 | Claude Duet | BANNER-001 | defect found and fixed by the builder, before release] Reading the connection rules once more: `account_hibernation` hides a hibernated member from profile pages for everyone but staff, but the banner still showed and counted them, and answered for their own page. Fixed in `bannerBlend.js` with the shared rules in `hibernation.js`; a new test covers it, and removing either half of the fix makes that test fail. Module tests 11 of 11, `kit.test.mjs` 9 of 9, on the stand-in. No app file changed.
- [2026-12-31T02:36:00-05:00 | Claude Duet | BANNER-001 | for the review] GitHub's full run stops at main's five browser failures before the data service's own tests, and the quick checks run only `kit.test.mjs` from them. So the data service's whole list, this module's tests included, still has to be run once in the real local runtime.
- [2026-12-31T02:52:00-05:00 | Claude Duet | BANNER-001 | review note 1 closed] The separate review of 705d45e6 passed with notes. Its first: a member someone has blocked could credit them on a film with any award text, and it showed on their banner. Checked, and true. A credit across a block, in either direction, now gives no laurel (`bannerBlend.js`, and the preview's `mock.ts`), with a test on each side; removing either half of the rule makes the data service's test fail. Module tests 11 of 11, `kit.test.mjs` 9 of 9, on the stand-in.
- Known limit, not changed: the site has no way for a member to accept or refuse a film credit yet. A choice for the owner.
- [2026-12-31T02:52:00-05:00 | Claude Duet | BANNER-001 | builder's own checks, not an independent review] Full run 52923116865 on 8cab18f6 (app files the same as 705d45e6): types pass; app tests 3,020 passed, 17 skipped, 0 failed; browser tests 269 passed, 5 failed, the same 5 as main. The banner beside two videos passes at nine widths.
- [2026-12-31T03:21:00-05:00 | Claude Duet | BANNER-001 | completed] Live. PR #216 merged as 94d7737a, migration 0470 applied, released (run 52929809205), smoke test 16 of 16, `profile_banner_blend` on since 08:18 UTC. Details in `BUILD-LOG.md` and `CURRENT-STATUS.md`.
