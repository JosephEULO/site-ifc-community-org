# STUDIO-PHOTOS-001: "Change photo" works on the live site

- Agent: Claude Duet, Anthropic cloud session, model not recorded. Branch `agent/claude-duet/studio-photos-001-change-photo`, base main ad330c9f.
- State, 2026-12-31 ET: proposed. Draft pull request, not reviewed, not merged, not released.

## What was wrong
"Change photo" (Super Admin only, on Home, the Lounge, Discover, the page headers and the default profile cover) never worked on the live site, for two reasons:
1. The upload was refused: the two lists of places a site picture may go didn't know these photos.
2. The choice itself was kept only in the Super Admin's own browser, as in the preview, so nobody else would have seen it.

## What changed
- Uploads: the data service (`modules/studioPhotos.js`, used by `modules/media.js`) and the media Worker's path rule (`_shared/media.ts`) accept `studio_<id>`, as a banner, from a Super Admin only.
- Saving: `GET /site/photos` (everyone) and `POST /site/photos/:id` (Super Admin, one audit line per change). Kept in the existing table `site_images`, slot `studio:<id>`. No migration.
- App: `core/api/studioPhotos.ts` saves there; `ModuleSync` reads the list when the site opens and when the tab comes back. The preview keeps its own in the browser, as before.
- No new switch: this repairs buttons that are already there, and nothing looks different until a Super Admin changes a photo.

## Checks
- Data service `media.test.mjs` 8 of 8, every photo's place for a Super Admin, a Moderator and a member. Media Worker 38 of 38. Each new rule was removed in turn and a test failed each time.
- Whole data service list, without the real Workers runtime: the same 188 tests fail on main and here, all for want of that runtime; 1,290 pass here, 1,288 on main.
- Not run here: app tests, types, the build and browser tests (GitHub's checks run the first three).

## Not in this change
- "Change banner" on Home and the Indie Film Lab page, the Lab card's picture there, and their slides are also kept only in the browser. Same kind of fix, not asked for yet.
- A replaced photo's old file stays in storage, as with other replaced pictures.

## Way back
Release the version before. Saved photos stay in `site_images` and are simply not read.

## Released
- [2026-12-31T23:57:19-05:00 | Claude Duet | Anthropic cloud session | model not recorded] Reviewed and passed at 04c41018 (reported), merged as 1624a4b0 (#245) and live since 04:52 UTC on Jan 1, 2027 (deploy-production run 53090783291) on the owner's words "Put the fix live". Smoke test 53090914757 passed, 16 of 16. Way back: release 868de1c1; no database step.
- Tests on 04c41018: app 3,093 passed, 17 skipped; browser 336 passed, 29 skipped, 5 failed, the same 5 that fail on main (run 53084864927, observed). Types, build, production bundle and the changed tests passed (run 53087255905, observed). Whole data service list 1,478 of 1,478 and media service 38 of 38 (run on a cloud computer, reported by the coordinating session).
- Not seen: a real photo being changed on the live site.
