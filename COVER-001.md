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
- Trade-off: between about 640 and 768 px of screen (an open phone or a small tablet held upright) the banner is a little shorter than the old 256 px (207 to 240 px), and shows the whole picture instead of trimming its sides.
- No switch (a direct layout fix), no database, data service or permission change. No module boundary or contract changes; MODULE-REGISTRY.md is unchanged.
- Rollback: revert the merge.

## BUILD-LOG supplement

- [2026-12-31T17:35:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | COVER-001 | Built, tests to run on GitHub] New `ChapterCover.tsx`, used by `ChaptersPages.tsx` and `ChapterSite.tsx`; two optional settings on `PictureEditor.tsx`; one new phrase in four languages; tests in `chapterCover.ui.test.tsx` and `e2e/chapter-cover.spec.ts`.
- Read only, to find the shapes in use: two chapters have a banner in production, New York City (2172 × 724, with lettering) and New Jersey (1376 × 768, a photo with no lettering). Nothing was changed there.
- [2026-12-31T17:51:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | COVER-001 | First run, on 5684bc41] Run 53048398113: types pass; 3,044 app tests pass, 17 skipped; browser tests 275 pass, 28 skipped, 7 fail. Five of the seven fail on main too (member-levels-editor at 390 px, pilot-hq on computer and phone, kindness-cards-split, kindness-code-v2). The other two are this task's own size check, at 320 px: it held the lettering's right edge to a rounded-up 80%, and exactly 80% shows there. The real edge is at 79%, so the check now uses the measured numbers; the app code is unchanged. Quick checks 53050084507 on the same commit: types, this task's screen tests and the build pass.
- The app's packages are not installed in this session, so types, tests and the build run on GitHub.

## Notes for later

- The small chapter cards on Home (`ChapterTile`) crop the artwork to a tile, behind the chapter's name. With several cards in a row the lettering can be cut there. Not changed: outside this ask.
- LANG-015 (#166) and LANG-016 (#217) add languages; `chapters.json` has one new phrase, `coverAdvice`, to translate there.
- #219 also edits `ChapterSite.tsx`, in other lines.
