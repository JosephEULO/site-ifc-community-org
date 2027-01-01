# COVER-001: taller chapter banners

Records for this task, kept in one file because other open pull requests edit the shared logs (as BANNER-001 does).
Owner's ask, Dec 31, 2026, with a screenshot of the New York City chapter page: make these banners taller. The bottom of
the lettering in the artwork was cut off.

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T17:30:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | COVER-001 | In progress] Branch `agent/claude-duet/chapter-banner-taller-n21m90` from main 76542563.
- **Cause.** The chapter banner had a fixed height: 176 px on phones, 256 px above 640 px of screen. On a computer the page is up to 1344 px wide, so the frame was 5.25 times as wide as it was tall. The New York City artwork is 3 to 1 (2172 × 724), so more than 40% of its height was hidden. Change cover showed its preview at 4 to 1, a shape no page used.
- **Change.** The frame has the artwork's own shape, 3 to 1, wherever there are 528 px of room or more: 448 px tall at the widest page, which is its natural upper limit. On a phone 3 to 1 would be a strip about 110 px tall, so the banner stays 176 px tall there and only the left and right edges are trimmed; the middle 60% or more of the picture always shows.
- **Change cover** (the chapter's page and Admin > Chapters) previews the same 3 to 1 and says the best size, in English, Spanish, French and Portuguese.
- **No picture:** those chapters keep the shorter drawn banner, or none while `mobile_layout_v2` is on, exactly as before.
- Applies to a chapter's page, a chapter's own site and the page a guest sees there. Rooms, profiles and events keep their banners: the picture editor's new `frame` and `advice` are optional and used by chapters only.
- Trade-off in the first version (4f24adcd), since removed: from 640 to 815 px of screen (an open folding phone or a small tablet held upright, a phone held sideways) the banner was shorter than the old 256 px, 197 to 255 px, and showed the whole picture instead of trimming its sides. Corrected Dec 31, 2026 after the separate review; this line first said "640 to 768 px, 207 to 240".
- **Second round, after that review (Dec 31, 2026):** the owner asked for taller, so the banner is never shorter than before: at least 256 px from 640 px of screen, as well as at least 176 px on phones. On those in-between screens it is the same height as before and trims the outer edges, at most 11.5% on each side at 640 px (worked out from the layout); the New York City lettering runs from 23.8% to 79%. Where the **Change** line above says 528 px of room, that now holds only below 640 px of screen; from there up it is 768 px. The one exception to "never shorter" is a phone under 352 px wide: 160 px at 320, so that all the lettering fits.
- No switch (a direct layout fix), no database, data service or permission change. No module boundary or contract changes; MODULE-REGISTRY.md is unchanged.
- Rollback: revert the merge.

## BUILD-LOG supplement

- [2026-12-31T17:35:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | COVER-001 | Built, tests to run on GitHub] New `ChapterCover.tsx`, used by `ChaptersPages.tsx` and `ChapterSite.tsx`; two optional settings on `PictureEditor.tsx`; one new phrase in four languages; tests in `chapterCover.ui.test.tsx` and `e2e/chapter-cover.spec.ts`.
- Read only, to find the shapes in use: two chapters have a banner in production, New York City (2172 × 724, with lettering) and New Jersey (1376 × 768, a photo with no lettering). Nothing was changed there.
- [2026-12-31T17:51:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | COVER-001 | First run, on 5684bc41] Run 53048398113: types pass; 3,044 app tests pass, 17 skipped; browser tests 275 pass, 28 skipped, 7 fail. Five of the seven fail on main too (member-levels-editor at 390 px, pilot-hq on computer and phone, kindness-cards-split, kindness-code-v2). The other two are this task's own size check, at 320 px: it held the lettering's right edge to a rounded-up 80%, and exactly 80% shows there. The real edge is at 79%, so the check now uses the measured numbers; the app code is unchanged. Quick checks 53050084507 on the same commit: types, this task's screen tests and the build pass.
- [2026-12-31T18:19:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | COVER-001 | Checked at 4f24adcd] Quick checks 53051268809: types, screen tests and build pass. Full run 53051262868: 3,044 app tests pass, 17 skipped; browser tests 277 pass, 28 skipped, 5 fail, the same five as on main (run 52932911490). A separate review by another session passed 4f24adcd.
- [2026-12-31T18:30:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | COVER-001 | Second round built, tests to run on GitHub] `ChapterCover.tsx`: a smallest height of 256 px from 640 px of screen. The browser test now holds the banner to its old height as a minimum and checks the lettering at all 17 sizes, not only on phones. Two screen tests added for the places the review found untested: the page a guest sees on a chapter's own site, and the Cover button in Admin > Chapters.
- [2026-12-31T18:40:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | COVER-001 | First run of the second round, on 37804f9f] Quick checks 53055446335: types pass; 4 of this task's 5 screen tests pass. The new Admin > Chapters test looked for the Cover button by its exact name, and the test browser leaves out the space between the button's visible word and the part for screen readers. The test now allows for that, as the page admin's test does; the app code is unchanged.
- [2026-12-31T19:25:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | COVER-001 | Merged and released] Tests on 6da8bcfe: quick checks 53056368442 pass; full run 53056360958, 3,046 app tests pass, browser 277 pass, 5 fail, the same five as on main. Merged as 0dfa7805 and live since 7:15 PM ET; see BUILD-LOG.md. Seen on the live site, signed out: New York City at 1440 px (390 px tall, whole picture), 669 px (256 px tall, all the lettering) and 500 px (176 px tall, all the lettering); New Jersey at 1440 px.
- Correction: the entries above stamped 18:30 and 18:40 were written at about 18:28 and 18:36.
- The app's packages are not installed in this session, so types, tests and the build run on GitHub.

## Notes for later

- The small chapter cards on Home (`ChapterTile`) crop the artwork to a tile, behind the chapter's name. With several cards in a row the lettering can be cut there. Not changed: outside this ask.
- LANG-015 (#166) and LANG-016 (#217) add languages; `chapters.json` has one new phrase, `coverAdvice`, to translate there. The words check fails until the later one of the two pull requests adds it (or lists it with `pnpm i18n:pending`).
- #219 also edits `ChapterSite.tsx`, in other lines.
