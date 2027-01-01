# REEL-002: Featured Work, two videos side by side, and a reel form that fills itself in

Records for this task, kept in one file because other open pull requests edit the shared logs (as ROLL-210 and REEL-001 do).
Owner's ask, Dec 31, 2026: move the title, the reel label and the length under the video and leave room for a second video
beside it on a member's profile; fill in the title and length once a member pastes the link; remove the arrows on both sides.

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T01:03:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | In progress] Branch agent/claude-duet/featured-work-two-up-oqrzzd from main d15de252.
- **Layout (no switch: a direct layout fix the owner asked for).** Only `FeaturedWork` in `ProfileOverview.tsx` changes.
  - The width that counts is the card's own (container query): from 448 px two across, narrower one above the other. That keeps two across on a small laptop, where the right-hand column takes 24 rem, and on a phone turned sideways. The card can be moved to the narrow column, and a folding phone changes width while the page is open.
  - Three or more videos: pages of two with a dot for each pair under the videos (44 px to tap). "View all work" opens all of them, as before. Sections hold up to 6 reels each.
  - One video: visitors see it larger; its owner sees "Add a second video" in the free place, which opens Edit profile.
  - `ReelPlayer` and its import are untouched, so REEL-001 (#174) still merges into this file.
- **Fill in (kit feature `video_autofill`, off, no migration, no tables).** See `community-app/modules/video_autofill/MODULE.md`.
- Affected: the member profile's Overview tab, Edit profile's reel sections, one new data-service route, `cloudflare/data` test list. Not affected: the classic profile page, Talent, casting and audition forms, self-tapes, saved profiles.
- Risk: low. The layout is live for everyone once released; the rest does nothing until its switch is on.
- Rollback: revert the merge. Nothing saved changes shape, so older code reads every profile.

## MODULE-REGISTRY supplement

- [2026-12-31T01:03:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Proposed] Kit module video_autofill "Fill in video details" (you group, feature of core_profiles, off): fills in a reel's title and length from a pasted YouTube or Vimeo link, through POST /m/video-autofill/lookup. No tables, no migration, no key.

## BUILD-LOG supplement

- [2026-12-31T01:03:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | In progress] First checkpoint: layout, module, words in four languages, tests written.
- [2026-12-31T01:36:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Ready for review] Code finished at 0feeeba7 (two across from 448 px). Draft pull request #215. This entry changes records only.

## ERROR-LOG supplement

- [2026-12-31T01:03:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Open, not caused here] The first time a kit switch with no row is turned on, no audit line is written (admin.js compares with a missing row). Found while reading; left alone, because it touches every kit module.

## VERIFICATION-LOG supplement

- [2026-12-31T01:03:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Self-check, not independent] `node scripts/modules/check.mjs`: 0 problems. `node --test modules/video_autofill/tests/worker/lookup.test.mjs`: 5 of 5 passed. The app's packages are not installed in this session, so types, app tests and browser tests run on GitHub.
- [2026-12-31T01:36:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Self-check, not independent] Full GitHub run 52912995828 on 0feeeba7: types passed; app tests 3,003 passed, 17 skipped, 0 failed; browser tests 239 passed, 5 failed. The 5 are the ones that fail on main d15de252 too (run 52900553534): member-levels-editor at 390 px, pilot-hq To test on computer and phone, kindness-cards-split and kindness-code-v2 re-accept on phone. The new browser tests passed: Featured Work with one, two and three videos at 12 screen sizes, and the form filling itself in. Because of those 5, that run stopped before the build and the data service's own tests; the pull request's quick checks cover the build and the tests this change adds, and their result is in the pull request.
- Not run: the data service's full test list. Not tested: real lookups at YouTube and Vimeo (this session's network refuses both sites; answers were faked, from their published documentation). Whether YouTube's player tells the length before play is pressed isn't known, so the form asks for a press of play. es, fr and pt words are drafts, not read by a native speaker.

## HANDOFF supplement

- Waiting for: an independent review of the exact commit, then the owner's yes to merge, his yes to release, and his yes to turn video_autofill on. None has been given.

## CHANGELOG supplement

- [2026-12-31T01:03:00-05:00 | Claude Duet | Anthropic cloud session | REEL-002 | Proposed] Featured Work on a profile shows two videos side by side with the title and length under each, and no arrows; on narrow screens they stack. Behind a switch that starts off, a reel's title and length fill in after the link is pasted.

## RELEASE supplement

- [2026-12-31T02:16:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Released] Separate review approved d9c57059 with six small notes. The owner said yes to the merge, then to going live after the tests, straight to production. PR #215 merged as df1ca502; deploy-production run 52921314685 and smoke run 52921507230 (16 of 16) passed. Previous live commit for a rollback: d15de252.
- Seen on the live site, signed out: the home page and one member profile load, the video's title and label are under it, and there are no arrows. Not seen: a profile with two videos, a video playing, signed-in pages, real lookups at YouTube and Vimeo.
- Open, the review's notes for later: an old filled-in title stays when the link is removed (ReelAutofill.tsx); two players share one screen reader name (MediaEmbed.tsx); "Add a second video" opens the top of Edit profile, not the reel section (ProfileOverview.tsx); at window widths of about 1,024 to 1,149 px the videos stack; the lookup limit counts per running copy of the service (routes.js); one line in MODULE.md about the off state.
- [2026-12-31T02:20:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Switch on] video_autofill turned on in production at 07:18 UTC, on the owner's word. One real YouTube video and one real Vimeo video checked against the two sites' public details addresses, not through a member's own paste on the live site.

# Part 2: the type of each video, a smaller title, and the length beside it

Owner's ask, Dec 31, 2026: let the member pick the type of video from a menu (Demo Reel, Edit Reel, Acting Reel and so on) or
write their own; make the title smaller and put the length next to it in parentheses, like (7:18).

## BUILD-PLAN supplement, part 2

- [2026-12-31T02:35:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | In progress] Same branch, from main bde81f45 (its earlier pull requests #215 and #218 are merged).
- **Title and length (no switch: a direct layout fix the owner asked for).** Featured Work: the title goes from 20 px to 14 px, the size of the project titles on the same tab, with the length right after it, "Night Shift (7:18)", and the type on its own line below. The Reels tab and the classic page write the length the same way. A length someone typed with parentheses isn't given a second pair.
- **Type menu (kit feature `video_types`, off, no migration, no tables, no route).** See `community-app/modules/video_types/MODULE.md`. 25 types, drawn from the site's own roles, plus "Write your own…" (up to 40 characters).
- **Videos saved before this.** No type was ever saved per video: the label was, and stays, the name of the section it is in ("Demo reel" or "Acting reel"). They open in the menu on that name and show it until the member picks another. On the Spanish, French and Portuguese site that name now shows in the reader's language, as it already does elsewhere.
- Affected: the profile's Overview and Reels tabs, the classic profile page, Edit profile's reel sections. Not affected: the data service's code beyond its module lists, casting and audition forms, the Rooms showcase.
- Overlap: #174 (reel pop-up) also edits `ProfileOverview.tsx` and `portfolio/renderers.tsx`; `ReelPlayer` is untouched here, and the line under a reel in `renderers.tsx` is now `ReelWords`, which #174's own copy of that line should use when the two meet. #216 (member banner) shares only the generated module lists: `kitModules.generated.js`, `moduleCatalog.js`, `manifests.generated.ts`. Whichever merges second runs `pnpm gen:modules` again.
- Rollback: revert the merge. A saved type is one more text beside the title; older code ignores it.

## MODULE-REGISTRY supplement, part 2

- [2026-12-31T02:35:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Proposed] Kit module video_types "Type of video" (you group, feature of core_profiles, off): a menu for what each video in Featured Work is, or the member's own words. No tables, no migration, no route, no key.

## CHANGELOG supplement, part 2

- [2026-12-31T02:35:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Proposed] In Featured Work the title is smaller with the length beside it in parentheses. Behind a switch that starts off, members pick what each video is from a menu or write their own.

## BUILD-LOG supplement, part 2

- [2026-12-31T02:55:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Ready for review] Code finished at a18f68a8. Draft pull request #220. This entry changes records only.

## VERIFICATION-LOG supplement, part 2

- [2026-12-31T02:55:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Self-check, not independent] `node scripts/modules/check.mjs`: 0 problems. Full GitHub run 52924572365 on a18f68a8: types passed; app tests 3,013 passed, 17 skipped, 0 failed; browser tests 241 passed, 5 failed. The 5 are the ones that fail on main too (member-levels-editor at 390 px, pilot-hq To test on computer and phone, kindness-cards-split and kindness-code-v2 re-accept on phone). Passed: Featured Work with one, two and three videos, and picking or writing a type, at 12 screen sizes on the computer and phone projects.
- Because of those 5, that run stopped before the build and the data service's own tests. The pull request's quick checks cover the build and the data service's bundle; their result is in the pull request.
- Production, read only: 11 saved videos (10 under Demo reel, 1 under Acting reel); none has a saved type, so all keep that label.
- Not run: the data service's full test list (this change adds one entry to its module lists and no code). Not checked: a real phone; es, fr and pt words by a native speaker.

## HANDOFF supplement, part 2

- Waiting for: an independent review of the exact commit, then the owner's yes to merge, his yes to release, and his yes to turn video_types on. None has been given. Blockers: none.

## Corrections after the separate review of 0cc0abc3 (part 2)

- [2026-12-31T03:03:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Ready for the reviewer to look again] The review passed 0cc0abc3 with notes. Closed here:
  1. The data service now cleans a written-in type when a profile is saved: one line, no direction marks, at most 40 characters (`cleanVideoKind`, called from `cleanPortfolio`). Before, only the form and the display limited it. This is the one change to the data service's code in part 2; it corrects the "Affected" line above.
  2. A video with no working link showed its length twice, on the picture and beside the title. It now shows beside the title only, on the Reels tab and in Featured Work.
  3. The member's own words stay in the form while they look at other menu lines, until they save or leave.
- **Seen by everyone once released, with the switch on or off (layout, no switch):** in Featured Work the type label ("Demo reel", "Acting reel") moves to a line of its own under the title, gets smaller (14 px to 12 px), and shows in the reader's language instead of always in English; the title gets smaller and the length moves beside it in parentheses.
- Order: the owner said to merge this after the review. The merge waits until the member banner (#216) is released from main, so that release doesn't carry this layout before the owner has said yes to it.

## Merged, part 2

- [2026-12-31T04:05:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Merged, not released] PR #220 merged at cfd29055 as e987fc26 (08:38 UTC; main was 94d7737a), on the owner's word "Merge after the review", after the separate review passed that exact commit. No release, no switch change, no database step. `video_types` stays off.
- Merged main, menu and member banner (#216) together: full GitHub run 52932911490 on e987fc26. Types passed; app tests 3,032 passed, 17 skipped, 0 failed; browser tests 271 passed, 5 failed. The 5 are the same as before on main (member-levels-editor at 390 px, pilot-hq To test on computer and phone, kindness-cards-split and kindness-code-v2 re-accept on phone). Because of them that run stopped before the build and the data service's own tests. The pull request's quick checks (run 52932861932), started as it merged, passed, build and data service bundle included. CodeQL's three analyses on e987fc26 passed.
- Earlier, on cfd29055 (run 52928117562): the first try stopped at one sign-up test (`legal.ui.test.tsx`), which this change doesn't touch. It passed when the run was repeated, and on e987fc26.
- Not run on part 2: the data service's full test list. Not checked: a real phone; es, fr and pt words by a native speaker.
- **The next release of main carries this**, whatever that release is for: the smaller title, the length beside it in parentheses and the type label on its own smaller line have no switch. The owner has not yet said yes to that going live.
- Still separate, each with its own yes: the release, and turning `video_types` on.
- Second to merge fixes the overlap: #174 (reel pop-up) conflicts in `renderers.tsx` and `ProfileOverview.tsx`. Its tile should use `ReelWords` and no longer pass the length, or the length shows twice.
- [2026-12-31T21:40:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | REEL-002 | Live] Part 2 went live in 0dfa7805 (2027-01-01 00:15 UTC), and `video_types` was turned on at 02:38 UTC at the owner's request. Not seen on the live site signed in.
