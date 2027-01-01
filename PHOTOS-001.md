# PHOTOS-001: photos on a member's profile

Records for this task, kept in one file because other open pull requests edit the shared logs (as BANNER-001 and REEL-002 do).
Owner's ask, Dec 31, 2026: new sections for member profiles. He saw a mock-up of all of them, was asked which part to
build first, and answered "Photos".

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T03:45:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | PHOTOS-001 | In progress] Branch `agent/claude-duet/photos-001-profile-photos` from main 94d7737a.
- **Kit feature `profile_photos`** (You group, feature of core_profiles, off to start). With the switch off, profiles are exactly as they are today.
  - A Photos section on the profile: the member's photos in the order they chose, in three collections (Headshots, Stills, On set), with a viewer to look through them.
  - The member adds a photo, writes a description, picks the collection and who can see it, puts them in order, and removes one for good.
  - Other members can report a photo; moderators hide it or leave it up.
- **Why its own table.** Who can see each photo, blocks, reports and hiding have to be decided by the data service for every single photo, and by the media service for every file. The profile's `portfolio` text can't do that.
- **Database.** Two new tables of the module's own (block 0480-0489). Nothing existing changes. They are created only on the owner's yes.
- **Media.** Uses the existing photo upload and storage. Nothing new is stored in a new place, and no test uploads anything to the live storage.
- Affected: the member profile (Studio and classic layouts), the moderation page, the rule for reading a profile file (`media.js`).
- Not affected: Featured Work and the video work on #220 and #174 (`ProfileOverview.tsx`, `PortfolioEditor.tsx`, `renderers.tsx`), and the languages work on #217.
- Not in this task: comments on photos, videos, credits, focus, and projects in development. Each is its own later part.
- Rollback: turn the switch off, or revert the merge. The tables can stay.

## MODULE-REGISTRY supplement

| Field | Value |
|---|---|
| ID, name | `profile_photos`, "Photos on profiles" |
| Kind, parent, level | Kit feature; `core_profiles`; every level from Community Member |
| Switch | Off to start; a missing row reads off |
| Database | `0480_profile_photos.sql`: `profile_photos`, `profile_photo_reports` (block 0480-0489). Not applied anywhere |
| Routes | Under `/m/profile-photos/`; the media service asks the same rule before it hands out a file |
| Used by | Member profile (Studio and classic), Moderation page |
| Uses | Photo upload and storage, blocks, profile privacy, audit log |
| Owner, status | Owner: Joseph Eulo. Built, not merged, not released, not switched on |

## BUILD-LOG supplement

- Correction: the starting entry above carries the wrong time; it was written at about 03:21.
- [2026-12-31T03:37:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | PHOTOS-001 | Completed, awaiting independent review] Built the module's rules and routes (26985714), then the screens, words in four languages and tests (b2a54824). Details: `community-app/modules/profile_photos/MODULE.md`.
- Shared files touched, each by a few lines: `StudioProfile.tsx`, `ProfilePage.tsx`, `ModerationPage.tsx`, `ReportDialog.tsx` (an optional custom report); data service `media.js`, `public.js`, `memberLinks.js`, `moduleCatalog.js`.
- [2026-12-31T03:41:00-05:00 | Claude Duet | PHOTOS-001 | recovery point] Before bringing main in: branch and GitHub both at b2a54824, main at e987fc26 (PR #220 merged). No clash. The module script reports its files up to date.
- Overlap to expect: #174 and #217 add to the same generated module files, `moduleCatalog.js` and test list. Whichever merges second runs `pnpm gen:modules` again and keeps both entries. #217 brings more languages, so this module's words need those languages too once it is in.

## VERIFICATION-LOG supplement

- [2026-12-31T03:41:00-05:00 | Claude Duet | PHOTOS-001 | builder's own checks, not an independent review]
  - `node scripts/modules/check.mjs`: 0 problems. Words in four languages carry the same keys and blanks.
  - Data service, in the builder's sandbox with Node's own SQLite standing in for Cloudflare's local runtime (the app's packages aren't installed there): the module's 16 tests pass, before and after bringing main in, and `kit.test.mjs` 9 of 9.
  - 21 rules were taken out one at a time (audience, blocks, hiding, reports, ownership, limits, file checks). The tests caught all 21.
  - Nothing was uploaded to the live storage, and no live database was read or changed.
- Not checked: a real phone or foldable, a real upload to the storage, and the Spanish, French and Portuguese words by a native speaker.
- [2026-12-31T03:46:00-05:00 | Claude Duet | PHOTOS-001 | builder's own checks] First full run on GitHub, 52932763983 at b2a54824: types pass; app tests 3,038 passed, 17 skipped, 4 failed, all four in this task's own new screen test. One was a real fault: while a member's own photos loaded, or when they couldn't be read, the section told them they had none. Now it waits for the answer (b3124626). Browser tests don't start when an app test fails, so none ran.
- [2026-12-31T03:58:00-05:00 | Claude Duet | PHOTOS-001 | builder's own checks] Second full run, 52933867863 at b3124626 with main e987fc26 in: types pass; app tests 3,051 passed, 17 skipped, 2 failed, both on the name a screen reader gets for "See all", which could run into the next word. Named in full now. Browser tests again not started.
- [2026-12-31T04:23:00-05:00 | Claude Duet | PHOTOS-001 | builder's own checks] Third full run, 52935413264 at 9714db3e (main e987fc26 in): types pass; app tests 3,053 passed, 17 skipped, 0 failed; browser tests 290 passed, 35 skipped, 5 failed. A run of main itself at e987fc26 (52932911490) has the same 5: member-levels-editor at 390 px, pilot-hq on computer and phone, kindness-cards-split, kindness-code-v2 (the admin page and button faults that #219 fixes). The photos pass at nine widths from 320 to 1600, on a phone held sideways, by swipe, with the switch off, and with a real JPG whose location note is gone before it leaves the page.
- Not run: the app build and the data service's whole test list in Cloudflare's real local runtime. GitHub's full run stops at main's five browser failures before it gets to them. They need the packages installed somewhere, or #219 merged first.

## HANDOFF supplement

- Next: an independent review of the pull request's exact commit. Then, each on the owner's own yes: merge, apply `0480_profile_photos.sql`, release, and switch on `profile_photos`.
- Order matters: the two tables come before the switch.
- Worth a careful look in review: `profilePhotos.js` and its hook in `media.js`, since every portfolio file now passes through it.
- The owner was first told that photos need no database change except for hiding single photos. They need two new tables; tell him plainly.
- Found along the way, in the site as it is today and not changed here: when a member deletes their own account, the files they uploaded stay in storage. Only the Super Admin's delete clears them. A fix is a task of its own, for the owner to decide.

## CHANGELOG supplement

- Unreleased: members can show photos on their profile, in collections and an order they choose, with a viewer, a choice of who sees each one, and reporting (`profile_photos`, off).

## 2026-12-31, about 11:20 PM ET: onto tonight's main
- [Claude Duet | Anthropic cloud session | model not recorded] Main ad330c9f merged in, still switched off and not released. Thirteen files clashed; both sides kept. `0078_media_removals.sql` is main's own version, because that table is already in production; from here it only adds rules for a single photo's file (`mediaRemovals.js`).
- Checks: module check clean; media removals 14, photo files 4, kit 9, media 6, photos routes 18, all pass. App tests, types, build and browser tests not run on this version yet.
- Next: a review of the difference, the full tests, then the owner's yes for the merge, migration 0480, the release and the switch `profile_photos`, each on its own.

## 2026-12-31T23:57:19-05:00: main with #243, #246 and #245 merged in
- [Claude Duet | Anthropic cloud session | model not recorded] Main 1624a4b0 merged in, still switched off and not released. One file clashed, `cloudflare/data/src/modules/media.js` (two import lines, both kept).
- Checks: module check clean; media 8, media removals 14, photo files 4, kit 9, module catalog 4, member erase 5, list complete 2, photos routes 18, media Worker 38, all pass. Whole data service list without the real Workers runtime: the same 184 tests fail on main and here, all for want of that runtime, and none more here. App tests, types, build and browser tests not run on this version yet.

## 2027-01-01T00:07:33-05:00: follow-up, one photo only
- [Claude Duet | Anthropic cloud session | model not recorded] From the separate review of 250b1daa (passed with notes): the clean-up of files took a single file in any member's folder, and asked "still in use?" only for profile photos. Now a single file is taken only when it is a photo of a profile, and only while the photos' table is there to ask. Anything else is left alone, as before PHOTOS-001. Nothing used the wider rule.
- The check that was taken out of `media-removals.test.mjs` is back, for the site without the photos' table, with every other folder added to it.
- Checks: media removals 14, photo files 4, media 8, member erase 5, photos routes 18, all pass; each new rule was removed in turn and a test failed each time. Not reviewed, not merged.
- For the release: migration 0480 is applied alone. 0370 (Support Guide) still waits, and the usual command would run both.
